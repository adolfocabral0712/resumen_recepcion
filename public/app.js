const el=id=>document.getElementById(id);
const meses=['Todos','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Setiembre','Octubre','Noviembre','Diciembre'];
const metricas=[['Viajes','viajes',0],['Muestras','muestras',0],['Neto total','neto',2],['Peso por camión','peso',2],['Volumen total','volumen',2],['MCS promedio por camión','mcs',2],['Densidad promedio','densidad',3]];
function elegidos(id){
  return [...el(id).querySelectorAll('input:checked')].map(input=>Number(input.value)).sort((a,b)=>a-b);
}
function casillas(id, valores, seleccion){
  el(id).replaceChildren(...valores.map(v=>{
    const label=document.createElement('label'), input=document.createElement('input');
    input.type='checkbox';input.value=v;input.checked=seleccion.includes(v);
    label.append(input,id==='mes'?(v===0?'Todos los meses':meses[v]):String(v));
    return label;
  }));
}

const nf=[0,1,2,3].map(d=>new Intl.NumberFormat('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d}));
const campos=['deposito','origen','producto','periodo','anio','mes','muestras','densidad','detalle'];
let activa, informe;
const pasos=['deposito','anio','mes','producto','origen','periodo'];
const nombresPeriodo={operativo:'Operativo FRIMOSA',upm:'Cierre UPM',calendario:'Calendario'};
const multiple=id=>id==='anio'||id==='mes';
function habilitar(id,activo){
  if(multiple(id)){
    const panel=el(id).closest('details');
    panel.inert=!activo;
    if(!activo)panel.open=false;
  }else el(id).disabled=!activo;
}
function limpiar(id){
  habilitar(id,false);
  if(multiple(id)){
    el(id).replaceChildren();
    el(id+'-texto').textContent='Seleccionar';
  }else{
    const inicial=new Option('Seleccionar…','');
    inicial.disabled=true;
    el(id).replaceChildren(inicial);
    el(id).selectedIndex=0;
  }
}
function presentar(filas){
  const seleccionMes=elegidos('mes').filter(Boolean), seleccionAnio=elegidos('anio');
  const mensual=el('detalle').checked || seleccionMes.length>0;
  const upm=el('periodo').value==='upm';
  const fechaLocal=iso=>iso.split('-').reverse().join('/');
  const cabecera=['Año',...(mensual?['Mes']:[]),'Producto',...metricas.map(m=>m[0])];
  const datos=filas.map(r=>[r.anio,...(mensual?[meses[r.mes]]:[]),r.producto,...metricas.map(([,k,d])=>r[k]==null?'—':nf[d].format(Number(r[k])))]);
  const tabla=document.querySelector('table');
  tabla.tHead.replaceChildren();tabla.tBodies[0].replaceChildren();
  function fila(celdas,header){
    const tr=(header?tabla.tHead:tabla.tBodies[0]).insertRow();
    celdas.forEach((v,i)=>{
      const td=document.createElement(header?'th':'td');
      if(i<cabecera.length-7) td.className='left'+(cabecera[i]==='Producto'?' product':'');
      else if(['Peso por camión','MCS promedio por camión'].includes(cabecera[i]))td.className='avg';
      td.textContent=v;tr.append(td);
    });
  }
  fila(cabecera,true);datos.forEach(d=>fila(d,false));
  const suma=k=>filas.reduce((a,r)=>a+Number(r[k]||0),0);
  const notas=[];
  if(suma('altas_usadas'))notas.push('MCS de '+suma('altas_usadas')+' altas por ajuste. En las filas que usan altas, la densidad se calcula como neto total / volumen total.');
  if(suma('volumen_calculado'))notas.push('Volumen calculado con neto y densidad en '+suma('volumen_calculado')+' viajes.');
  if(suma('densidad_calculada'))notas.push('Densidad calculada con neto y volumen en '+suma('densidad_calculada')+' viajes.');
  if(suma('sin_volumen'))notas.push('Volumen insuficiente en '+suma('sin_volumen')+' viajes. Los grupos afectados muestran — en volumen total y MCS por camión.');
  el('nota').textContent=notas.join(' ');
  el('titulo').textContent=el('origen').value;
  el('corte').textContent=[el('deposito').value || 'Todos los depósitos',...(el('producto').value?[el('producto').value]:[]),seleccionAnio.join(', '),
    seleccionMes.length?seleccionMes.map(m=>meses[m]).join(', '):'Todos los meses',el('periodo').selectedOptions[0].text].join(' · ');
  if(upm && seleccionAnio.length===1 && (!mensual || seleccionMes.length===1) && filas[0].desde){
    el('corte').textContent+=' · '+fechaLocal(filas[0].desde)+' al '+fechaLocal(filas[0].hasta);
  }
  if(upm && seleccionAnio.includes(2023) && (!seleccionMes.length || seleccionMes.includes(5))){
    notas.push('Cobertura parcial de 2023, desde el 01/05. Falta el cierre de abril.');
    el('nota').textContent=notas.join(' ');
  }
  informe={cabecera,datos,notas};el('reporte').hidden=false;
}
async function actualizar(cambio){
  activa?.abort();const control=new AbortController();activa=control;
  el('reporte').hidden=true;el('estado').textContent='Consultando…';
  async function api(ruta, extras={}){
    const params=new URLSearchParams(['deposito','origen','producto','periodo','muestras','densidad'].map(k=>[k,el(k).value]));
    for(const [k,v] of Object.entries(extras))params.set(k,v);
    const res=await fetch('/api/'+ruta+'?'+params,{signal:control.signal});
    if(!res.ok)throw Error('Error de consulta ('+res.status+').');
    return res.json();
  }
  try{
    const indice=pasos.indexOf(cambio);
    if(cambio==='inicio' || indice>=0){
      el('cobertura').hidden=true;
      pasos.slice(indice+1).forEach(limpiar);
      if(multiple(cambio)){
        const lista=elegidos(cambio);
        el(cambio+'-texto').textContent=lista.map(v=>cambio==='anio'?v:v?meses[v]:'Todos los meses').join(', ') || 'Seleccionar';
        if(!lista.length){el('estado').textContent='';return;}
      }
      const siguiente=pasos[indice+1];
      if(siguiente){
        const params=new URLSearchParams({paso:siguiente,deposito:el('deposito').value,
          producto:el('producto').value,origen:el('origen').value});
        elegidos('anio').forEach(v=>params.append('anios',v));
        elegidos('mes').filter(Boolean).forEach(v=>params.append('meses',v));
        const res=await fetch(siguiente==='deposito'?'/api/depositos':'/api/filtros?'+params,{signal:control.signal});
        if(!res.ok)throw Error('Error al cargar el filtro ('+res.status+').');
        const valores=await res.json();
        if(control.signal.aborted)return;
        if(!valores.length){el('estado').textContent='Sin opciones para esta selección.';return;}
        if(multiple(siguiente))casillas(siguiente,siguiente==='mes'?[0,...valores]:valores,[]);
        else{
          if(siguiente==='deposito'||siguiente==='producto')el(siguiente).add(new Option(siguiente==='deposito'?'Todos los depósitos':'Todos los productos',''));
          for(const v of valores)el(siguiente).add(new Option(siguiente==='periodo'?nombresPeriodo[v]:v,v));
        }
        habilitar(siguiente,true);
        el('estado').textContent='';
        return;
      }
    }
    if(!el('periodo').value){el('estado').textContent='';return;}
    el('cobertura').hidden=el('periodo').value!=='upm';
    const anios=elegidos('anio'), seleccionMes=elegidos('mes').filter(Boolean);
    const detalle=seleccionMes.length || el('detalle').checked?'mensual':'anual';
    const filas=[];
    for(const anio of anios){
      const grupo=await api('informe',{anio,mes:seleccionMes.length===1?seleccionMes[0]:0,detalle});
      for(const r of grupo){
        if(!seleccionMes.length || seleccionMes.includes(Number(r.mes)))filas.push({...r,anio});
      }
    }
    if(!filas.length){el('estado').textContent='Sin viajes para esta selección.';return;}
    presentar(filas);el('estado').textContent='';
  }catch(e){if(!control.signal.aborted)el('estado').textContent=e.message;}
}
function descargar(){
  const {cabecera,datos,notas}=informe;
  const c=document.createElement('canvas'),g=c.getContext('2d');
  const anchos=cabecera.map((v,i)=>v==='Año'?85:v==='Producto'?350:v==='Mes'?130:([95,105,150,165,150,240,185][i-(cabecera.length-7)]));
  c.width=48+anchos.reduce((a,b)=>a+b,0);c.height=175+datos.length*42+notas.length*25;
  g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
  function escribir(s,x,y,fuente,color,ancho){g.font=fuente+'px Arial';g.fillStyle=color;g.fillText(s,x,y,ancho);}
  g.fillStyle='#242321';g.fillRect(0,0,c.width,104);g.fillStyle='#e86f18';g.fillRect(0,0,7,104);
  escribir(el('corte').textContent,28,32,'bold 17','#ffb86b',c.width-60);
  escribir(el('titulo').textContent,28,79,'bold 35','white',c.width-60);
  [cabecera,...datos].forEach((r,i)=>{
    const y=104+42*i;g.fillStyle=i===0?'#efede9':i%2?'white':'#faf9f7';g.fillRect(0,y,c.width,42);
    let x=24;r.forEach((valor,j)=>{
      const izq=j<cabecera.length-7;g.textAlign=izq?'left':'right';
      escribir(valor,izq?x+6:x+anchos[j]-7,y+28,i===0?'bold 15':'18',['Peso por camión','MCS promedio por camión'].includes(cabecera[j])?'#a34712':'#242321',anchos[j]-15);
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
el('mes').addEventListener('change',({target})=>{
  if(!target.checked)return;
  for(const input of el('mes').querySelectorAll('input')){
    if(input!==target && (target.value==='0' || input.value==='0'))input.checked=false;
  }
});
campos.forEach(k=>el(k).addEventListener('change',()=>{
  if(!pasos.includes(k) && !el('periodo').value)return;
  actualizar(k);
}));
el('png').onclick=descargar;
actualizar('inicio');
