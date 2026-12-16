const el = id => document.getElementById(id);
const campos = ['origen','producto','periodo','anio','mes','muestras','densidad'];
const meses = ['Todos','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Setiembre','Octubre','Noviembre','Diciembre'];
meses.forEach((m,i)=>el('mes').add(new Option(m,i)));
let activo;
function opciones(id, valores) {
  const s=el(id), previo=s.value;
  s.replaceChildren(...valores.map(v=>new Option(v,v)));
  if(valores.some(v=>String(v)===previo)) s.value=previo;
}
function dibujar(r) {
  const c=el('cuadro'), g=c.getContext('2d');
  g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
  g.fillStyle='#1f1f1f';g.fillRect(0,0,1500,250);
  g.fillStyle='#e86f18';g.fillRect(0,244,1500,6);
  function texto(s,x,y,t,color,max,bold=false){
    g.fillStyle=color;g.font=(bold?'bold ':'')+t+'px Arial';g.fillText(s,x,y,max);
  }
  texto('RESUMEN DE RECEPCIÓN',40,56,24,'#ffb86b',650,true);
  const corte=[el('mes').value==='0'?'':meses[el('mes').value],el('anio').value,'·',el('periodo').selectedOptions[0].text].filter(Boolean).join(' ');
  g.textAlign='right';texto(corte,1460,56,22,'white',650);g.textAlign='left';
  texto(el('origen').value,40,150,70,'white',1410,true);
  texto(el('producto').value,40,211,32,'white',1410);
  const camposTarjeta=[['Viajes','viajes',0],['Muestras','muestras',0],['Neto total','neto',2],
    ['Peso por|camión','peso',2],['Volumen total','volumen',2],['MCS promedio|por camión','mcs',2],['Densidad|promedio','densidad',3]];
  const descripcion=[];
  camposTarjeta.forEach(([label,key,d],i)=>{
    const x=27+210*i;
    if(i){g.fillStyle='#dfdedc';g.fillRect(x-13,300,2,160);}
    label.split('|').forEach((line,j)=>texto(line,x,330+j*29,23,'#595959',188));
    const valor=r[key]==null?'—':Number(r[key]).toLocaleString('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d});
    texto(valor,x,432,41,['peso','mcs'].includes(key)?'#c65312':'#1f1f1f',187,true);
    descripcion.push(label.replace('|',' ')+': '+valor);
  });
  c.setAttribute('role','img');c.setAttribute('aria-label',descripcion.join('. '));c.hidden=false;
}
async function actualizar(cambio) {
  activo?.abort();
  const control=new AbortController();activo=control;
  const estado=el('estado');
  estado.textContent='Consultando…';el('cuadro').hidden=true;el('descarga').disabled=true;
  async function api(ruta) {
    const params=new URLSearchParams(campos.map(k=>[k,el(k).value]));
    const res=await fetch('/api/'+ruta+'?'+params,{signal:control.signal});
    if(!res.ok) throw Error('Error de consulta. Revisá la conexión con PostgreSQL y la vista de recepción.');
    return res.json();
  }
  try {
    if(cambio==='inicio') opciones('origen',await api('origenes'));
    if(['inicio','origen'].includes(cambio)) opciones('producto',await api('productos'));
    if(['inicio','origen','producto','periodo'].includes(cambio)) opciones('anio',await api('anios'));
    if(!el('anio').value){estado.textContent='Sin viajes con fecha para esta selección.';return;}
    const r=await api('resumen');
    if(!Number(r.viajes)){estado.textContent='Sin viajes para el período seleccionado.';return;}
    dibujar(r);estado.textContent='';el('descarga').disabled=false;
  } catch(e){if(!control.signal.aborted) estado.textContent=e.message;}
}
campos.forEach(k=>el(k).addEventListener('change',()=>actualizar(k)));
el('descarga').onclick=()=>{
  const a=document.createElement('a');a.href=el('cuadro').toDataURL();
  a.download=[el('origen').value,el('producto').value,el('anio').value,meses[el('mes').value],el('periodo').value].join('_').replace(/[^\p{L}\p{N}_.-]/gu,'_')+'.png';a.click();
};
actualizar('inicio');
