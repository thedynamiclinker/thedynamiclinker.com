'use strict';
const views=[
  ['homestead','Austin, Texas','A little house on a leafy lane, seen from the garden path'],
  ['wilmington','Wilmington, North Carolina','A room in the family home in Wilmington'],
  ['airport','At the airport','The departure hall at a small airport'],
  ['isla-vista','Isla Vista, California','The street in Isla Vista'],
  ['workspace','A table with an outlet','A laptop at True Texas BBQ'],
  ['night','After dark','A stone spiral on the Isla Vista bluffs under a crescent moon']
];
const picture=document.getElementById('scene');
const caption=document.getElementById('caption');
let current=0;
function show(delta){
  current=(current+delta+views.length)%views.length;
  const [image,name,description]=views[current];
  picture.src='/ancestral/'+image+'.png';picture.alt=description;caption.textContent=name;
}
for(const button of document.querySelectorAll('[data-step]')){
  button.hidden=false;
  button.addEventListener('click',()=>show(Number(button.dataset.step)));
}
document.getElementById('atlas').addEventListener('keydown',e=>{
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();show(e.key==='ArrowLeft'?-1:1);}
});
