import { Client } from 'pg';

const depositoSQL = "CASE WHEN upper(trim(deposito))='FRIMOSA' THEN 'FRIMOSA' ELSE deposito END";
const vista = `(SELECT origen, producto, fecha, neto, volumen, muestras, densidad, densidad_promedio,
    ${depositoSQL} AS deposito FROM public.vw_recepcion_web) AS recepcion`;
const vistaAltas = `(SELECT origen, producto, fecha, volumen, ${depositoSQL} AS deposito
    FROM public.vw_recepcion_altas_mcs) AS ajustes`;

function normalizarDeposito(valor) {
  return valor?.trim().toUpperCase()==='FRIMOSA' ? 'FRIMOSA' : valor;
}
const json = (v, status = 200) => Response.json(v, {status, headers: {'Cache-Control':'no-store'}});
// Cierres inclusivos informados por UPM, en orden mensual.
const cierresUPM = [
  '2023-05-29','2023-06-28','2023-07-27','2023-08-29','2023-09-27','2023-10-27','2023-11-28','2023-12-28',
  '2024-01-28','2024-02-27','2024-03-25','2024-04-25','2024-05-29','2024-06-26',
  '2024-07-29','2024-08-28','2024-09-26','2024-10-29','2024-11-27','2024-12-30',
  '2025-01-29','2025-02-26','2025-03-27','2025-04-25','2025-05-28','2025-06-26',
  '2025-07-29','2025-08-27','2025-09-26','2025-10-29','2025-11-26','2025-12-29',
  '2026-01-28','2026-02-25','2026-03-27','2026-04-27','2026-05-27','2026-06-26',
  '2026-07-29','2026-08-27','2026-09-28','2026-10-28','2026-11-26','2026-12-29'
];
const periodosUPM = cierresUPM.map((fin,i) => {
  const mes = fin.slice(0,7);
  const inicio = i ? new Date(Date.parse(cierresUPM[i-1]+'T00:00:00Z')+86400000)
    .toISOString().slice(0,10) : mes+'-01';
  return {mes,inicio,fin};
});
const fechaUPM = '(CASE ' + periodosUPM.map(({mes,inicio,fin}) =>
  `WHEN fecha BETWEEN DATE '${inicio}' AND DATE '${fin}' THEN DATE '${mes}-01'`
).join(' ') + ' END)';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ruta = url.pathname;
    if (!['/api/catalogo','/api/cuadro','/api/filtros','/api/depositos','/api/origenes','/api/productos','/api/anios','/api/resumen','/api/informe'].includes(ruta)) return json({error:'Ruta desconocida'},404);
    if (request.method !== 'GET') return json({error:'Método no permitido'},405);
    const p = url.searchParams;
    const deposito = normalizarDeposito(p.get('deposito')) || null;
    const origen = p.get('origen'), producto = p.get('producto') || null;
    const multiple = ruta === '/api/cuadro' || ruta === '/api/catalogo';
    const upm = p.get('periodo') === 'upm' && (multiple || /upm/i.test(origen || ''));
    const fecha = upm ? fechaUPM : p.get('periodo') === 'operativo'
      ? "(CASE WHEN extract(day FROM fecha)>=26 THEN date_trunc('month',fecha)+interval '1 month' ELSE fecha END)" : 'fecha';
    let sql, args = [];
    const depositos=p.getAll('depositos').map(normalizarDeposito);
    const soloDefecto=p.get('automatico')==='1';
    const esDepositoUPM="coalesce(deposito,'') ILIKE '%UPM%'";
    const condicionDeposito=`(cardinality($1::text[])=0 OR deposito=ANY($1))` +
      (upm ? ' AND '+esDepositoUPM : soloDefecto ? ' AND NOT ('+esDepositoUPM+')' : '');
    if(ruta==='/api/catalogo'){
      sql=`SELECT DISTINCT extract(year FROM ${fecha})::int AS anio,
        extract(month FROM ${fecha})::int AS mes, producto, origen FROM ${vista}
        WHERE ${condicionDeposito} AND ${fecha} IS NOT NULL`;
      args=[depositos];
    }
    if (ruta === '/api/filtros') {
      const campos = {anio:'anio', mes:'mes', producto:'producto', origen:'origen', periodo:'tipo'};
      const paso = p.get('paso');
      if (!Object.hasOwn(campos,paso)) return json({error:'Filtro inválido'},400);
      const valores = clave => p.getAll(clave).map(Number);
      const anios = valores('anios'), meses = valores('meses');
      if (anios.some(n=>!Number.isInteger(n)||n<1000||n>9999) ||
          meses.some(n=>!Number.isInteger(n)||n<1||n>12)) return json({error:'Fecha inválida'},400);
      // El período se elige al final. Una entrada puede pertenecer a meses distintos según el cierre.
      sql = `WITH fechas AS (
        SELECT DISTINCT fecha, producto, origen FROM ${vista}
        WHERE ($1::text IS NULL OR deposito=$1) AND ($4::text IS NULL OR producto=$4)
          AND ($5::text IS NULL OR origen=$5)
      ), opciones AS (
        SELECT producto, origen, tipo, extract(year FROM corte)::int AS anio,
          extract(month FROM corte)::int AS mes
        FROM fechas CROSS JOIN LATERAL (VALUES
          ('calendario',fecha),
          ('operativo',CASE WHEN extract(day FROM fecha)>=26 THEN date_trunc('month',fecha)+interval '1 month' ELSE fecha END),
          ('upm',CASE WHEN origen ILIKE '%upm%' THEN ${fechaUPM} END)
        ) AS periodos(tipo,corte) WHERE corte IS NOT NULL
      ) SELECT DISTINCT ${campos[paso]} AS valor FROM opciones
        WHERE (cardinality($2::int[])=0 OR anio=ANY($2))
          AND (cardinality($3::int[])=0 OR mes=ANY($3)) AND ${campos[paso]} IS NOT NULL
        ORDER BY 1 ${paso==='anio'?'DESC':'ASC'}`;
      args = [deposito,anios,meses,producto,origen || null];
    }
    if (ruta === '/api/depositos') sql = 'SELECT DISTINCT deposito AS valor FROM ' + vista + ' WHERE deposito IS NOT NULL ORDER BY 1';
    if (ruta === '/api/origenes') {
      sql = 'SELECT DISTINCT origen AS valor FROM ' + vista + ' WHERE ($1::text IS NULL OR deposito=$1) ORDER BY 1';
      args = [deposito];
    }
    if (ruta === '/api/productos') {
      sql = 'SELECT DISTINCT producto AS valor FROM ' + vista + " WHERE origen=$1 AND ($2::text IS NULL OR deposito=$2) AND producto IS NOT NULL AND producto<>'' ORDER BY 1";
      args = [origen,deposito];
    }
    if (ruta === '/api/anios') {
      sql = `SELECT DISTINCT extract(year FROM ${fecha})::int AS valor FROM ${vista}
             WHERE origen=$1 AND ($2::text IS NULL OR producto=$2) AND ($3::text IS NULL OR deposito=$3) AND ${fecha} IS NOT NULL ORDER BY 1 DESC`;
      args = [origen,producto,deposito];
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
    if (ruta === '/api/informe' || ruta === '/api/cuadro') {
      const anio = Number(p.get('anio')), mes = Number(p.get('mes'));
      if (!multiple && (!origen || !Number.isInteger(anio) || anio < 1000 || anio > 9999 ||
          !Number.isInteger(mes) || mes < 0 || mes > 12)) return json({error:'Selección inválida'},400);
      const [preferida, alternativa] = p.get('densidad') === 'densidad_promedio'
        ? ['densidad_promedio','densidad'] : ['densidad','densidad_promedio'];
      const muestras = p.get('muestras') === 'contar' ? 'count(muestras)' : 'coalesce(sum(public.recepcion_web_numero(muestras)),0)';
      const anioBase=`extract(year FROM ${fecha})::int`;
      const alcance=multiple ? `${condicionDeposito} AND ${fecha} IS NOT NULL
        AND (cardinality($2::int[])=0 OR ${anioBase}=ANY($2))
        AND (cardinality($5::text[])=0 OR producto=ANY($5))
        AND (cardinality($6::text[])=0 OR origen=ANY($6))`
        : `origen=$1 AND ($5::text IS NULL OR deposito=$5) AND ($6::text IS NULL OR producto=$6) AND extract(year FROM ${fecha})=$2`;
      const mesesFiltro=multiple?'(cardinality($3::int[])=0 OR mes_op=ANY($3))':'($3::int=0 OR mes_op=$3)';
      sql = `WITH base AS (
        SELECT *, ${anioBase} AS ejercicio, extract(month FROM ${fecha})::int AS mes_op,
          (origen ILIKE '%UPM%' OR origen ILIKE '%Montes del Plata%') AS especial,
          coalesce(CASE WHEN ${preferida}>0 THEN ${preferida} END,
                   CASE WHEN ${alternativa}>0 THEN ${alternativa} END) AS dens_disponible
        FROM ${vista} WHERE ${alcance}
      ), viajes AS (
        SELECT *, CASE WHEN especial THEN coalesce(CASE WHEN volumen>0 THEN volumen END,
                     CASE WHEN neto>0 THEN neto/dens_disponible END) ELSE volumen END AS vol,
          CASE WHEN especial THEN coalesce(dens_disponible,
                     CASE WHEN volumen>0 AND neto>0 THEN neto/volumen END) ELSE ${preferida} END AS dens,
          mes_op AS mes_base
        FROM base WHERE ${mesesFiltro}
      ), entradas AS (
        SELECT deposito, origen, ejercicio, producto, mes_base, especial, count(*) AS viajes, ${muestras} AS muestras,
          sum(neto) AS neto, count(neto) AS con_neto, sum(vol) AS vol_entradas,
          count(*) FILTER (WHERE volumen>0) AS con_vol_registrado,
          count(*) FILTER (WHERE especial AND vol IS NULL) AS faltantes,
          sum(dens) AS suma_dens, count(dens) AS con_dens,
          count(*) FILTER (WHERE especial AND vol IS NOT NULL AND coalesce(volumen,0)<=0) AS vol_calc,
          count(*) FILTER (WHERE especial AND dens IS NOT NULL AND dens_disponible IS NULL) AS dens_calc
        FROM viajes GROUP BY deposito, origen, ejercicio, producto, mes_base, especial
      ), altas AS (
        SELECT deposito, origen, ${anioBase} AS ejercicio, producto, extract(month FROM ${fecha})::int AS mes_base,
          sum(volumen) AS vol_altas, count(*) AS altas
        FROM ${vistaAltas}
        WHERE ${alcance}
        GROUP BY deposito, origen, ejercicio, producto, extract(month FROM ${fecha})::int
        HAVING sum(volumen)>0 AND count(volumen)=count(*)
      ), combinado AS (
        SELECT e.*, a.vol_altas, a.altas,
          (e.especial AND e.con_vol_registrado=0 AND a.vol_altas IS NOT NULL) AS usar_altas
        FROM entradas e LEFT JOIN altas a ON e.producto=a.producto AND e.mes_base=a.mes_base AND e.ejercicio=a.ejercicio AND e.origen=a.origen AND e.deposito IS NOT DISTINCT FROM a.deposito
      ), resumen AS (
        SELECT ejercicio AS anio, origen, producto, CASE WHEN $4::boolean THEN mes_base END AS mes,
          sum(viajes) AS viajes, sum(muestras) AS muestras, sum(neto) AS neto,
          sum(con_neto) AS con_neto,
          sum(CASE WHEN usar_altas THEN vol_altas ELSE vol_entradas END) AS vol,
          sum(CASE WHEN usar_altas THEN 0 ELSE faltantes END) AS sin_volumen,
          sum(CASE WHEN usar_altas THEN altas ELSE 0 END) AS altas_usadas,
          sum(CASE WHEN usar_altas THEN 0 ELSE vol_calc END) AS volumen_calculado,
          sum(CASE WHEN usar_altas THEN 0 ELSE dens_calc END) AS densidad_calculada,
          sum(suma_dens)/nullif(sum(con_dens),0) AS dens_entradas
        FROM combinado GROUP BY ejercicio, origen, producto, CASE WHEN $4::boolean THEN mes_base END
      ) SELECT anio, origen, producto, mes, viajes, muestras, round(neto,2) AS neto, round(neto/viajes,2) AS peso,
          CASE WHEN sin_volumen=0 THEN round(vol,2) END AS volumen,
          CASE WHEN sin_volumen=0 THEN round(vol/viajes,2) END AS mcs,
          CASE WHEN altas_usadas=0 THEN round(dens_entradas,3)
               WHEN sin_volumen=0 AND con_neto=viajes THEN round(neto/nullif(vol,0),3) END AS densidad,
          sin_volumen, altas_usadas, volumen_calculado, densidad_calculada
        FROM resumen ORDER BY anio, mes, origen, producto`;
      args = multiple ? [depositos,p.getAll('anios'),p.getAll('meses'),p.get('detalle')==='mensual',p.getAll('productos'),p.getAll('origenes')] : [origen,anio,mes,p.get('detalle') === 'mensual',deposito,producto];
    }
    const db = new Client({connectionString:env.HYPERDRIVE.connectionString});
    try {
      await db.connect();
      const {rows} = await db.query(sql,args);
      if(upm && ruta==='/api/cuadro'){
        for(const fila of rows){
          const intervalos=periodosUPM.filter(v=>Number(v.mes.slice(0,4))===fila.anio && (!fila.mes || Number(v.mes.slice(5))===fila.mes));
          fila.desde=intervalos[0]?.inicio;
          fila.hasta=intervalos.at(-1)?.fin;
        }
      }
      if (upm && ruta === '/api/informe') {
        const anio = p.get('anio'), mes = Number(p.get('mes'));
        const periodos = periodosUPM.filter(v => v.mes.startsWith(anio+'-') &&
          (!mes || Number(v.mes.slice(-2)) === mes));
        if (periodos.length) {
          for (const fila of rows) {
            const intervalo = fila.mes && periodosUPM.find(v =>
              v.mes === anio+'-'+String(fila.mes).padStart(2,'0'));
            fila.desde = intervalo ? intervalo.inicio : periodos[0].inicio;
            fila.hasta = intervalo ? intervalo.fin : periodos.at(-1).fin;
          }
        }
      }
      return json(ruta==='/api/resumen' ? rows[0] : (multiple || ruta==='/api/informe') ? rows : rows.map(r=>r.valor));
    } catch(e) {
      console.error('Consulta recepción',ruta,e.code || e.name);
      return json({error:'No se pudo consultar PostgreSQL. Revisá la conexión, la vista y el formato de los campos.'},503);
    } finally { await db.end().catch(()=>{}); }
  }
};
