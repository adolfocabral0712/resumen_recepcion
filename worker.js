import { Client } from 'pg';

const vista = 'public.vw_recepcion_web';
const json = (v, status = 200) => Response.json(v, {status, headers: {'Cache-Control':'no-store'}});
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ruta = url.pathname;
    if (!['/api/origenes','/api/productos','/api/anios','/api/resumen'].includes(ruta)) return json({error:'Ruta desconocida'},404);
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
             WHERE origen=$1 AND producto=$2 AND fecha IS NOT NULL ORDER BY 1 DESC`;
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
    const db = new Client({connectionString:env.HYPERDRIVE.connectionString});
    try {
      await db.connect();
      const {rows} = await db.query(sql,args);
      return json(ruta==='/api/resumen' ? rows[0] : rows.map(r=>r.valor));
    } catch(e) {
      console.error('Consulta recepción',ruta,e.code || e.name);
      return json({error:'No se pudo consultar PostgreSQL. Revisá la conexión, la vista y el formato de los campos.'},503);
    } finally { await db.end().catch(()=>{}); }
  }
};
