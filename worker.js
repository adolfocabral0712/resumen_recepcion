import { Client } from 'pg';

const vista = 'public.vw_recepcion_web';
const json = (v, status = 200) => Response.json(v, {status, headers: {'Cache-Control':'no-store'}});
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ruta = url.pathname;
    if (!['/api/origenes','/api/productos','/api/anios','/api/resumen','/api/informe'].includes(ruta)) return json({error:'Ruta desconocida'},404);
    if (request.method !== 'GET') return json({error:'Método no permitido'},405);
    const p = url.searchParams;
    const origen = p.get('origen'), producto = p.get('producto');
    const fecha = p.get('periodo') === 'operativo'
      ? "(CASE WHEN extract(day FROM fecha)>=26 THEN date_trunc('month',fecha)+interval '1 month' ELSE fecha END)" : 'fecha';
    let sql, args = [];
    if (ruta === '/api/origenes') sql = 'SELECT DISTINCT origen AS valor FROM ' + vista + ' ORDER BY 1';
    if (ruta === '/api/productos') {
      sql = 'SELECT DISTINCT producto AS valor FROM ' + vista + ' WHERE origen=$1 ORDER BY 1';
      args = [origen];
    }
    if (ruta === '/api/anios') {
      sql = `SELECT DISTINCT extract(year FROM ${fecha})::int AS valor FROM ${vista}
             WHERE origen=$1 AND ($2::text IS NULL OR producto=$2) AND fecha IS NOT NULL ORDER BY 1 DESC`;
      args = [origen,producto];
    }
    if (ruta === '/api/resumen') {
      const anio = Number(p.get('anio')), mes = Number(p.get('mes'));
      if (!Number.isInteger(anio) || anio<1000 || anio>9999 || !Number.isInteger(mes) || mes<0 || mes>12)
        return json({error:'Período inválido'},400);
      const muestras = p.get('muestras')==='contar' ? 'count(muestras)' : 'coalesce(sum(public.recepcion_web_numero(muestras)),0)';
      const dens = p.get('densidad')==='densidad_promedio' ? 'densidad_promedio' : 'densidad';
      sql = `SELECT count(*) AS viajes, ${muestras} AS muestras, round(sum(neto),2) AS neto,
              round(sum(neto)/nullif(count(*),0),2) AS peso, round(sum(volumen),2) AS volumen,
              round(sum(volumen)/nullif(count(*),0),2) AS mcs, round(avg(${dens}),3) AS densidad
              FROM ${vista} WHERE origen=$1 AND producto=$2 AND extract(year FROM ${fecha})=$3
              AND ($4::int=0 OR extract(month FROM ${fecha})=$4)`;
      args = [origen,producto,anio,mes];
    }
    if (ruta === '/api/informe') {
      const anio = Number(p.get('anio')), mes = Number(p.get('mes'));
      if (!origen || !Number.isInteger(anio) || anio < 1000 || anio > 9999 ||
          !Number.isInteger(mes) || mes < 0 || mes > 12) return json({error:'Selección inválida'},400);
      const [preferida, alternativa] = p.get('densidad') === 'densidad_promedio'
        ? ['densidad_promedio','densidad'] : ['densidad','densidad_promedio'];
      const muestras = p.get('muestras') === 'contar' ? 'count(muestras)' : 'coalesce(sum(public.recepcion_web_numero(muestras)),0)';
      sql = `WITH base AS (
        SELECT *, extract(month FROM ${fecha})::int AS mes_op,
          (origen ILIKE '%UPM%' OR origen ILIKE '%Montes del Plata%') AS especial,
          coalesce(CASE WHEN ${preferida}>0 THEN ${preferida} END,
                   CASE WHEN ${alternativa}>0 THEN ${alternativa} END) AS dens_disponible
        FROM ${vista} WHERE origen=$1 AND extract(year FROM ${fecha})=$2
      ), viajes AS (
        SELECT *, CASE WHEN especial THEN coalesce(CASE WHEN volumen>0 THEN volumen END,
                     CASE WHEN neto>0 THEN neto/dens_disponible END) ELSE volumen END AS vol,
          CASE WHEN especial THEN coalesce(dens_disponible,
                     CASE WHEN volumen>0 AND neto>0 THEN neto/volumen END) ELSE ${preferida} END AS dens,
          mes_op AS mes_base
        FROM base WHERE ($3::int=0 OR mes_op=$3)
      ), entradas AS (
        SELECT producto, mes_base, especial, count(*) AS viajes, ${muestras} AS muestras,
          sum(neto) AS neto, count(neto) AS con_neto, sum(vol) AS vol_entradas,
          count(*) FILTER (WHERE volumen>0) AS con_vol_registrado,
          count(*) FILTER (WHERE especial AND vol IS NULL) AS faltantes,
          sum(dens) AS suma_dens, count(dens) AS con_dens,
          count(*) FILTER (WHERE especial AND vol IS NOT NULL AND coalesce(volumen,0)<=0) AS vol_calc,
          count(*) FILTER (WHERE especial AND dens IS NOT NULL AND dens_disponible IS NULL) AS dens_calc
        FROM viajes GROUP BY producto, mes_base, especial
      ), altas AS (
        SELECT producto, extract(month FROM ${fecha})::int AS mes_base,
          sum(volumen) AS vol_altas, count(*) AS altas
        FROM public.vw_recepcion_altas_mcs
        WHERE origen=$1 AND extract(year FROM ${fecha})=$2
        GROUP BY producto, extract(month FROM ${fecha})::int
        HAVING sum(volumen)>0 AND count(volumen)=count(*)
      ), combinado AS (
        SELECT e.*, a.vol_altas, a.altas,
          (e.especial AND e.con_vol_registrado=0 AND a.vol_altas IS NOT NULL) AS usar_altas
        FROM entradas e LEFT JOIN altas a USING (producto, mes_base)
      ), resumen AS (
        SELECT producto, CASE WHEN $4::boolean THEN mes_base END AS mes,
          sum(viajes) AS viajes, sum(muestras) AS muestras, sum(neto) AS neto,
          sum(con_neto) AS con_neto,
          sum(CASE WHEN usar_altas THEN vol_altas ELSE vol_entradas END) AS vol,
          sum(CASE WHEN usar_altas THEN 0 ELSE faltantes END) AS sin_volumen,
          sum(CASE WHEN usar_altas THEN altas ELSE 0 END) AS altas_usadas,
          sum(CASE WHEN usar_altas THEN 0 ELSE vol_calc END) AS volumen_calculado,
          sum(CASE WHEN usar_altas THEN 0 ELSE dens_calc END) AS densidad_calculada,
          sum(suma_dens)/nullif(sum(con_dens),0) AS dens_entradas
        FROM combinado GROUP BY producto, CASE WHEN $4::boolean THEN mes_base END
      ) SELECT producto, mes, viajes, muestras, round(neto,2) AS neto, round(neto/viajes,2) AS peso,
          CASE WHEN sin_volumen=0 THEN round(vol,2) END AS volumen,
          CASE WHEN sin_volumen=0 THEN round(vol/viajes,2) END AS mcs,
          CASE WHEN altas_usadas=0 THEN round(dens_entradas,3)
               WHEN sin_volumen=0 AND con_neto=viajes THEN round(neto/nullif(vol,0),3) END AS densidad,
          sin_volumen, altas_usadas, volumen_calculado, densidad_calculada
        FROM resumen ORDER BY mes, producto`;
      args = [origen,anio,mes,p.get('detalle') === 'mensual'];
    }
    const db = new Client({connectionString:env.HYPERDRIVE.connectionString});
    try {
      await db.connect();
      const {rows} = await db.query(sql,args);
      return json(ruta==='/api/resumen' ? rows[0] : ruta==='/api/informe' ? rows : rows.map(r=>r.valor));
    } catch(e) {
      console.error('Consulta recepción',ruta,e.code || e.name);
      return json({error:'No se pudo consultar PostgreSQL. Revisá la conexión, la vista y el formato de los campos.'},503);
    } finally { await db.end().catch(()=>{}); }
  }
};
