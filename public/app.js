const el=id=>document.getElementById(id);
const meses=['Todos','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Setiembre','Octubre','Noviembre','Diciembre'];
const metricas=[['Viajes','viajes',0],['Muestras','muestras',0],['Neto total','neto',2],['Peso por camión','peso',2],['Volumen total','volumen',2],['MCS promedio por camión','mcs',2],['Densidad promedio','densidad',3]];
const pasos=['deposito','anio','mes','producto','origen','periodo'];
const todos={deposito:'Todos los depósitos',anio:'Todos los años',mes:'Todos los meses',producto:'Todos los productos',origen:'Todos los orígenes'};
const nombresPeriodo={operativo:'Operativo FRIMOSA',upm:'Cierre UPM',calendario:'Calendario'};
const seleccion=Object.fromEntries(pasos.map(k=>[k,[]]));
const nf=[0,1,2,3].map(d=>new Intl.NumberFormat('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d}));
let depositos=[], catalogo=[], catalogoListo=false, automatico=true, activa, informe;
function etiqueta(k,v){
  if(k==='periodo')return nombresPeriodo[v];
  if(!v)return todos[k];
  return k==='mes'?meses[v]:v;
}
function porDefecto(){
  const activos=seleccion.deposito.length?seleccion.deposito:depositos;
  const tipos=new Set(activos.map(v=>/upm/i.test(v)?'upm':'operativo'));
  // Todos los depósitos también incluye entradas sin depósito informado.
  if(!seleccion.deposito.length)tipos.add('operativo');
  return [...tipos];
}
function dibujar(k,opciones){
  const valores=seleccion[k],panel=el(k).closest('details');
  const dependeDelCatalogo=k!=='deposito' && k!=='periodo';
  const esperando=dependeDelCatalogo && !catalogoListo;
  panel.inert=esperando || !opciones.length;
  if(panel.inert)panel.open=false;
  el(k+'-texto').textContent=esperando?'Cargando opciones…':!opciones.length?'Sin opciones':
    valores.map(v=>etiqueta(k,v)).join(', ') || todos[k] || 'Seleccionar';
  const lista=panel.inert?[]:k==='periodo'?opciones:['',...opciones];
  el(k).replaceChildren(...lista.map(v=>{
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';input.value=v;
    input.checked=v?valores.includes(v):!valores.length;
    label.append(input,etiqueta(k,v));return label;
  }));
}
function dibujarFiltros(){
  dibujar('deposito',depositos);
  let filas=catalogo;
  for(const k of ['anio','mes','producto','origen']){
    const opciones=[...new Set(filas.map(r=>String(r[k])))];
    if(catalogoListo)seleccion[k]=seleccion[k].filter(v=>opciones.includes(v));
    opciones.sort(k==='anio'?(a,b)=>b-a:k==='mes'?(a,b)=>a-b:(a,b)=>a.localeCompare(b,'es'));
    dibujar(k,opciones);
    if(seleccion[k].length)filas=filas.filter(r=>seleccion[k].includes(String(r[k])));
  }
  const tipos=porDefecto().includes('upm')?['upm','operativo','calendario']:['operativo','calendario'];
  dibujar('periodo',tipos);
}
function calcularTotal(filas){
  function sumar(campo){
    let total=0;
    for(const fila of filas){
      if(fila[campo]==null)return null;
      total+=Number(fila[campo]);
    }
    return total;
  }
  const viajes=sumar('viajes'), muestras=sumar('muestras');
  const neto=sumar('neto'), volumen=sumar('volumen');
  const dividir=(cantidad,base)=>cantidad!=null && base>0?cantidad/base:null;
  return {viajes,muestras,neto,volumen,peso:dividir(neto,viajes),
    mcs:dividir(volumen,viajes),densidad:dividir(neto,volumen)};
}
function presentar(filas){
  const seleccionMes=seleccion.mes;
  const mensual=el('detalle').checked || seleccionMes.length>0;
  const comparar=seleccion.periodo.length>1;
  const cabecera=[...(comparar?['Período']:[]),'Año',...(mensual?['Mes']:[]),'Origen','Producto',...metricas.map(m=>m[0])];
  const datos=filas.map(r=>[...(comparar?[nombresPeriodo[r.periodo]]:[]),r.anio,...(mensual?[meses[r.mes]]:[]),r.origen,r.producto,...metricas.map(([,k,d])=>r[k]==null?'—':nf[d].format(Number(r[k])))]);
  const total=calcularTotal(filas);
  const filaTotal=Array(cabecera.length-metricas.length).fill('');
  filaTotal[0]='TOTAL';
  for(const [,campo,decimales] of metricas){
    filaTotal.push(total[campo]==null?'—':nf[decimales].format(total[campo]));
  }
  const tabla=document.querySelector('table');
  const pie=tabla.createTFoot();
  pie.replaceChildren();
  pie.style.fontWeight='700';
  pie.style.backgroundColor='#fff1e2';
  tabla.tHead.replaceChildren();tabla.tBodies[0].replaceChildren();
  function fila(celdas,header,seccion=header?tabla.tHead:tabla.tBodies[0]){
    const tr=seccion.insertRow();
    celdas.forEach((v,i)=>{
      const td=document.createElement(header?'th':'td');
      if(i<cabecera.length-7) td.className='left'+(cabecera[i]==='Producto'?' product':'');
      else if(['Peso por camión','MCS promedio por camión'].includes(cabecera[i]))td.className='avg';
      td.textContent=v;tr.append(td);
    });
  }
  fila(cabecera,true);datos.forEach(d=>fila(d,false));
  fila(filaTotal,false,pie);
  const notas=[];
  for(const periodo of seleccion.periodo){
    const grupo=filas.filter(r=>r.periodo===periodo);
    const prefijo=comparar?nombresPeriodo[periodo]+' · ':'';
    const suma=k=>grupo.reduce((a,r)=>a+Number(r[k]||0),0);
    if(suma('altas_usadas'))notas.push(prefijo+'MCS de '+suma('altas_usadas')+' altas por ajuste. En las filas que usan altas, la densidad se calcula como neto total / volumen total.');
    if(suma('volumen_calculado'))notas.push(prefijo+'Volumen calculado con neto y densidad en '+suma('volumen_calculado')+' viajes.');
    if(suma('densidad_calculada'))notas.push(prefijo+'Densidad calculada con neto y volumen en '+suma('densidad_calculada')+' viajes.');
    if(suma('sin_volumen'))notas.push(prefijo+'Volumen insuficiente en '+suma('sin_volumen')+' viajes. Los grupos afectados muestran — en volumen total y MCS por camión.');
  }
  el('nota').textContent=notas.join(' ');
  el('titulo').textContent=seleccion.origen.join(', ') || 'Todos los orígenes';
  el('corte').textContent=['deposito','anio','mes','producto','periodo'].map(k=>el(k+'-texto').textContent==='Seleccionar'?todos[k]:el(k+'-texto').textContent).join(' · ');
  if(seleccion.periodo.length===1 && seleccion.periodo[0]==='upm' && filas[0].desde && filas.every(r=>r.desde===filas[0].desde && r.hasta===filas[0].hasta)){
    const local=d=>d.split('-').reverse().join('/');
    el('corte').textContent+=' · '+local(filas[0].desde)+' al '+local(filas[0].hasta);
  }
  informe={cabecera,datos:[...datos,filaTotal],notas};el('reporte').hidden=false;
}
let claveCatalogo='';
async function actualizar(){
  activa?.abort();
  const control=new AbortController();activa=control;
  el('png').disabled=true;
  el('reporte').hidden=true;
  el('estado').textContent='Consultando…';
  async function api(ruta,params){
    const res=await fetch('/api/'+ruta+'?'+params,{signal:control.signal});
    if(!res.ok)throw Error('Error de consulta ('+res.status+').');
    return res.json();
  }
  try{
    if(!depositos.length)depositos=await api('depositos','');
    if(automatico)seleccion.periodo=porDefecto();

    const base=new URLSearchParams({automatico:automatico?'1':'0'});
    for(const v of seleccion.deposito)base.append('depositos',v);
    const periodos=seleccion.periodo;
    const clave=JSON.stringify([base.toString(),periodos]);
    async function consultar(ruta){
      const grupos=await Promise.all(periodos.map(async periodo=>{
        const params=new URLSearchParams(base);params.set('periodo',periodo);
        if(ruta==='cuadro'){
          for(const k of ['anio','mes','producto','origen']){
            const nombre={anio:'anios',mes:'meses',producto:'productos',origen:'origenes'}[k];
            for(const v of seleccion[k])params.append(nombre,v);
          }
          for(const k of ['densidad','muestras'])params.set(k,el(k).value);
          params.set('detalle',el('detalle').checked||seleccion.mes.length?'mensual':'anual');
        }
        return (await api(ruta,params)).map(r=>({...r,periodo}));
      }));
      return grupos.flat();
    }
    if(clave!==claveCatalogo){
      catalogoListo=false;
      catalogo=[];
      dibujarFiltros();
      el('estado').textContent='Cargando años, meses, productos y orígenes…';
      const opciones=await consultar('catalogo');
      if(control.signal.aborted)return;
      catalogo=opciones;
      claveCatalogo=clave;
    }
    catalogoListo=true;
    dibujarFiltros();
    el('estado').textContent='Consultando resultados…';
    const filas=await consultar('cuadro');
    if(control.signal.aborted)return;
    el('cobertura').hidden=!periodos.includes('upm');
    el('reporte').hidden=!filas.length;
    if(filas.length){presentar(filas);el('png').disabled=false;}
    el('estado').textContent=filas.length?'':'Sin viajes para esta selección.';
  }catch(e){
    if(control.signal.aborted)return;
    control.abort();el('reporte').hidden=true;
    if(!catalogoListo){
      for(const k of ['anio','mes','producto','origen'])el(k+'-texto').textContent='Carga pendiente';
    }
    const reintentar=document.createElement('button');
    reintentar.type='button';reintentar.textContent='Reintentar';reintentar.onclick=actualizar;
    el('estado').replaceChildren((catalogoListo?'No se pudo cargar el informe. ':'No se pudieron cargar las opciones. ')+e.message+' ',reintentar);
  }
}
function cambiar(k,input){
  const i=pasos.indexOf(k);
  seleccion[k]=input.value?[...el(k).querySelectorAll('input:checked')].map(n=>n.value).filter(Boolean):[];
  if(k==='periodo'){
    automatico=!seleccion.periodo.length;
  }else{
    for(const posterior of pasos.slice(i+1,-1))seleccion[posterior]=[];
    if(k==='deposito')automatico=true;
  }
  actualizar();
}
function descargar(){
  const {cabecera,datos,notas}=informe;
  const c=document.createElement('canvas'),g=c.getContext('2d');
  const anchos=cabecera.map((v,i)=>v==='Período'?190:v==='Año'?85:(v==='Origen'||v==='Producto')?350:v==='Mes'?130:([95,105,150,165,150,240,185][i-(cabecera.length-7)]));
  c.width=48+anchos.reduce((a,b)=>a+b,0);c.height=175+datos.length*42+notas.length*25;
  g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
  function escribir(s,x,y,fuente,color,ancho){g.font=fuente+'px Arial';g.fillStyle=color;g.fillText(s,x,y,ancho);}
  g.fillStyle='#242321';g.fillRect(0,0,c.width,104);g.fillStyle='#e86f18';g.fillRect(0,0,7,104);
  escribir(el('corte').textContent,28,32,'bold 17','#ffb86b',c.width-60);
  escribir(el('titulo').textContent,28,79,'bold 35','white',c.width-60);
  [cabecera,...datos].forEach((r,i)=>{
    const y=104+42*i;g.fillStyle=i===datos.length?'#fff1e2':i===0?'#efede9':i%2?'white':'#faf9f7';g.fillRect(0,y,c.width,42);
    let x=24;r.forEach((valor,j)=>{
      const izq=j<cabecera.length-7;g.textAlign=izq?'left':'right';
      escribir(valor,izq?x+6:x+anchos[j]-7,y+28,i===0?'bold 15':i===datos.length?'bold 18':'18',['Peso por camión','MCS promedio por camión'].includes(cabecera[j])?'#a34712':'#242321',anchos[j]-15);
      x+=anchos[j];
    });g.textAlign='left';
  });
  notas.forEach((n,i)=>escribir(n,28,170+42*datos.length+i*25,'15','#625950',c.width-55));
  c.toBlob(blob=>{
    if(!blob){el('estado').textContent='No se pudo exportar el cuadro. Seleccioná un mes para reducir su tamaño.';return;}
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;
    a.download=(el('titulo').textContent+'_'+el('corte').textContent).replace(/[^\p{L}\p{N}.-]+/gu,'_')+'.png';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
}
for(const k of pasos)el(k).addEventListener('change',e=>cambiar(k,e.target));
for(const k of ['muestras','densidad','detalle'])el(k).addEventListener('change',actualizar);
el('png').onclick=descargar;
actualizar();
