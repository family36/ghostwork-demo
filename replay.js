const $=id=>document.getElementById(id)
const labels={plan:'調査計画',search_issues:'課題検索',read_ci_results:'テスト結果',review:'リスク分析',inspect_changes:'変更点確認',read_release_notes:'リリースノート',check_dependencies:'依存関係',summarize_findings:'調査結果整理',report:'最終報告'}
const llm=new Set(['plan','review','report'])
function measure(run){
 const post=run.spans.filter(s=>s[1]>run.stop)
 const calls=post.filter(s=>llm.has(s[0])).length
 return {calls,tools:post.length-calls,tokens:post.reduce((n,s)=>n+s[3]+s[4],0),
  usd:post.reduce((n,s)=>n+s[3]*8+s[4]*40,0)/1e6,delay:run.end-run.stop}
}
const fmt=n=>n.toLocaleString('en-US')
const seconds=ms=>(ms/1000).toFixed(2)+'秒'
const summary=Object.values(recordings).reduce((a,r)=>{
 const m=measure(r.leaky)
 a.post+=m.tokens
 a.all+=r.leaky.spans.reduce((n,s)=>n+s[3]+s[4],0)
 return a
},{all:0,post:0})
$('percent').textContent=(100*summary.post/summary.all).toFixed(1)+'%'
$('total').textContent='修正前に記録された全'+fmt(summary.all)+'トークンのうち、'+fmt(summary.post)+'トークンは停止後に始まったAI呼び出しで使われました。修正後の3回では、停止後に新しく始まったAI呼び出しはありませんでした。'
let selected='3.5',frame,playing=false,finished=false,lanes,limit,origin,delay
function evidence(pair){
 const a=measure(pair.leaky),b=measure(pair.fixed)
 $('caption').textContent='開始から約'+selected+'秒後に停止を要求した2回の実測値です。'
 const rows=[['AI呼び出し',a.calls+' 回',b.calls+' 回'],['ツール実行',a.tools+' 回',b.tools+' 回'],['使用トークン',fmt(a.tokens),fmt(b.tokens)],['推定費用（米ドル）','$'+a.usd.toFixed(6),'$'+b.usd.toFixed(6)],['処理停止まで',seconds(a.delay),b.delay.toFixed(3)+' ms']]
 document.querySelector('tbody').innerHTML=rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')
 $('log').innerHTML=[pair.leaky,pair.fixed].map((r,i)=>'<h3>'+(i?'修正後':'修正前')+' ・ 停止受理 '+(r.stop/1000).toFixed(4)+' 秒</h3>'+r.spans.map(([name,start,end])=>{
 const after=start>r.stop
 return '<div class="logrow '+(after?'post':'')+'"><span>'+labels[name]+'</span><b>'+(start/1000).toFixed(4)+' – '+(end/1000).toFixed(4)+' 秒</b>'+(after?'停止後に開始':'停止前に開始')+'</div>'
 }).join('')).join('')
}
const position=ms=>(ms+origin)/limit*100
function draw(t,started){
 const done=t>=delay
 for(const lane of lanes){
  for(const {el,start,end} of lane.bars){
   el.classList.toggle('hidden',t<=start)
   el.style.width=Math.max(0,Math.min(t,end)-start)/limit*100+'%'
  }
  const halted=t>=lane.run.end-lane.run.stop
  lane.state.textContent=halted?(lane.fixed?'処理停止':'最後まで実行'):started?'処理継続中':'調査中'
  lane.state.className=halted?(lane.fixed?'done':'busy'):started?'busy':''
  lane.cursor.style.left=position(Math.min(t,lane.run.end-lane.run.stop))+'%'
  lane.cursor.hidden=!started||halted
 }
 $('clock').textContent='停止から +'+(t/1000).toFixed(2)+'s'
 if(done){
  const m=measure(lanes[0].run)
  $('message').textContent='修正前は停止後も'+seconds(m.delay)+'間動き、AIを'+m.calls+'回、ツールを'+m.tools+'回呼び出しました。修正後は新しい処理が0件でした。'
 }
}
function prepare(value){
 cancelAnimationFrame(frame)
 selected=value;playing=false;finished=false
 const pair=recordings[value]
 origin=Number(value)*1000
 delay=pair.leaky.end-pair.leaky.stop
 limit=Math.ceil((delay+origin)/1000)*1000
 for(const b of document.querySelectorAll('[data-t]'))b.setAttribute('aria-pressed',b.dataset.t===value)
 $('axis').innerHTML='<span class="pin" style="left:'+position(0)+'%">STOP</span>'
 for(let i=0;i<=limit;i+=2000){
  if(Math.abs(i-origin)<1450||i===0)continue
  $('axis').insertAdjacentHTML('beforeend','<span style="left:'+i/limit*100+'%">'+i/1000+'s</span>')
 }
 $('lanes').replaceChildren()
 lanes=[pair.leaky,pair.fixed].map((run,i)=>{
  const el=document.createElement('div')
  el.className='lane'
  el.innerHTML='<div class="label">'+(i?'修正後':'修正前')+'<span></span></div><div class="rail"><i class="line" style="left:'+position(0)+'%"></i><i class="line cursor"></i></div>'
  $('lanes').append(el)
  const rail=el.querySelector('.rail')
  const bars=run.spans.map(([name,a,b])=>{
   const start=a-run.stop,end=b-run.stop
   const block=document.createElement('div')
   block.className='block'+(start>0?' post':'')
   block.style.left=Math.max(0,position(start))+'%'
   block.title=labels[name]+' ・ '+seconds(b-a)
   if(llm.has(name))block.textContent='AI'
   rail.append(block)
   return {el:block,start,end}
  })
  return {run,bars,fixed:i===1,state:el.querySelector('.label span'),cursor:el.querySelector('.cursor')}
 })
 $('stop').innerHTML='<i></i> STOP';$('stop').className=''
 $('status').className='';$('status').textContent='画面：調査中'
 $('message').textContent='停止直前で一時停止しています。STOP を押して、上下の処理の違いを見比べてください。'
 draw(0,false);evidence(pair)
}
function play(){
 if(playing||finished){prepare(selected);return}
 playing=true
 $('status').textContent='画面：停止済み'
 $('status').className='accepted'
 $('stop').className='replay';$('stop').textContent='リセット'
 $('message').textContent='画面は停止済みです。オレンジの棒は、停止を受け付けたあとに新しく始まった処理です。'
 const begin=performance.now()
 function tick(now){
  const t=Math.min(delay,Math.max(0,(now-begin)*4))
  draw(t,true)
  if(t<delay)frame=requestAnimationFrame(tick)
  else{playing=false;finished=true;$('stop').textContent='最初に戻す'}
 }
 frame=requestAnimationFrame(tick)
}
for(const b of document.querySelectorAll('[data-t]'))b.onclick=()=>prepare(b.dataset.t)
$('stop').onclick=play
prepare(selected)
