const el=id=>document.getElementById(id);
const meses=['Todos','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Setiembre','Octubre','Noviembre','Diciembre'];
const metricas=[['Viajes','viajes',0],['Muestras','muestras',0],['Neto total','neto',2],['Peso por camión','peso',2],['Volumen total','volumen',2],['MCS promedio por camión','mcs',2],['Densidad promedio','densidad',3]];
meses.forEach((m,i)=>el('mes').add(new Option(m,i)));
const nf=[0,1,2,3].map(d=>new Intl.NumberFormat('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d}));
const campos=['origen','periodo','anio','mes','muestras','densidad','detalle'];
let activa, informe;
function opciones(id,lista){
  const s=el(id), anterior=s.value;
  s.replaceChildren(...lista.map(v=>new Option(v,v)));
  if(lista.some(v=>String(v)===anterior))s.value=anterior;
}
function presentar(filas){
  const mensual=el('detalle').checked;
  const upm=el('periodo').value==='upm';
  const fechaLocal=iso=>iso.split('-').reverse().join('/');
  const cabecera=[...(mensual?['Mes']:[]),'Producto',...metricas.map(m=>m[0])];
  const datos=filas.map(r=>[...(mensual?[meses[r.mes]]:[]),r.producto,...metricas.map(([,k,d])=>r[k]==null?'—':nf[d].format(Number(r[k])))]);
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
  el('corte').textContent=[el('mes').value==='0'?'Año completo':meses[el('mes').value],el('anio').value,el('periodo').selectedOptions[0].text].join(' · ');
  if(upm && !mensual && filas[0].desde) {
    el('corte').textContent+=' · '+fechaLocal(filas[0].desde)+' al '+fechaLocal(filas[0].hasta);
  }
  if(upm && el('anio').value==='2023' && ['0','5'].includes(el('mes').value)){
    notas.push('Cobertura parcial de 2023, desde el 01/05. Falta el cierre de abril.');
    el('nota').textContent=notas.join(' ');
  }
  informe={cabecera,datos,notas};el('reporte').hidden=false;
}
async function actualizar(cambio){
  activa?.abort();const control=new AbortController();activa=control;
  el('reporte').hidden=true;el('estado').textContent='Consultando…';
  async function api(ruta){
    const params=new URLSearchParams(campos.map(k=>[k,k==='detalle'?(el(k).checked?'mensual':'anual'):el(k).value]));
    const res=await fetch('/api/'+ruta+'?'+params,{signal:control.signal});
    if(!res.ok)throw Error('Error de consulta ('+res.status+').');
    return res.json();
  }
  try{
    if(cambio==='inicio')opciones('origen',await api('origenes'));
    const esUPM=/upm/i.test(el('origen').value);
    const selector=el('periodo'), opcion=selector.querySelector('[value="upm"]');
    const cambioDeGrupo=opcion.disabled===esUPM;
    opcion.disabled=!esUPM;opcion.hidden=!esUPM;
    if(cambio==='inicio' || (cambio==='origen' && cambioDeGrupo)){
      selector.value=esUPM?'upm':'operativo';
    }
    el('cobertura').hidden=selector.value!=='upm';
    if(['inicio','origen','periodo'].includes(cambio))opciones('anio',await api('anios'));
    const filas=el('anio').value?await api('informe'):[];
    if(!filas.length){el('estado').textContent='Sin viajes para esta selección.';return;}
    presentar(filas);el('estado').textContent='';
  }catch(e){if(!control.signal.aborted)el('estado').textContent=e.message;}
}
function descargar(){
  const {cabecera,datos,notas}=informe;
  const c=document.createElement('canvas'),g=c.getContext('2d');
  const anchos=cabecera.map((v,i)=>v==='Producto'?350:v==='Mes'?130:([95,105,150,165,150,240,185][i-(cabecera.length-7)]));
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
campos.forEach(k=>el(k).addEventListener('change',()=>actualizar(k)));
el('png').onclick=descargar;
actualizar('inicio');
