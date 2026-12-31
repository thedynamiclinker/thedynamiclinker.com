// Called inside the authenticated room's serialized mutation. Each bed, tree
// and rock has its own predecessor. A bare bed retains its last token, so an
// old water/plant request cannot resurrect a crop after it was harvested.
const beds=['soil:10:181','soil:29:181','soil:48:181','soil:10:201','soil:29:201','soil:48:201'];
const bench='bench:94:130';
const plots=new Set([...beds,bench,
  'grass:-45:178','grass:-20:180','grass:145:123','grass:199:121','grass:235:218',
  'rock:-77:225','rock:128:106','rock:213:216',
  'tree:-84:81','tree:-94:198','tree:-104:222','tree:68:237','tree:46:250',
  'tree:-89:40','tree:-66:43','tree:128:41','tree:152:45','tree:176:41',
  'tree:197:44','tree:219:41','tree:247:38','tree:166:106','tree:214:106']);
const crops=['bean','turnip','sunflower','carrot','wild','pumpkin','tomato',
  'corn','soybean','rice','wheat','strawberry','pepper','pea','millet','cucumber','cabbage','potato'];
const minute=60000;
const stamp=(age,now)=>now-(Number.isSafeInteger(age)&&age>0?Math.min(18*minute,age):0);
const regrow=id=>id.startsWith('tree:')?18*minute:id.startsWith('grass:')?3*minute:Infinity;

function plant(yard,seed,now){
  // Import at most one garden per seat. Take uncontested beds first, then
  // transplant any overlap into free soil. Never refill a harvested bed.
  const overflow=[];
  for(const [id,value] of Object.entries(seed)){
    if(!plots.has(id)||!Array.isArray(value))continue;
    const [kind,age]=value,old=yard.plots[id],tag='seed';
    if(beds.includes(id)&&crops.includes(kind)){
      const item={tag:'seed:'+kind,crop:kind};
      if(Number.isSafeInteger(age)&&age>=0)item.wet=stamp(age,now);
      if(!old)yard.plots[id]=item;
      else if(old.tag===item.tag){
        if(item.wet)old.wet=Math.min(old.wet||now,item.wet);
      }else if(old.crop)overflow.push(item);
    }else if(id===bench&&kind==='build'&&!old)yard.plots[id]={tag,built:true};
    else if(id!==bench&&!beds.includes(id)&&kind==='cut'&&!old)yard.plots[id]={tag,cut:stamp(age,now)};
  }
  for(const id of beds)if(!yard.plots[id]&&overflow.length)yard.plots[id]=overflow.shift();
}
function apply(yard,op,now){
  const [tag,id,prior,kind,age]=op;
  if(!plots.has(id))return false;
  const old=yard.plots[id];
  if((old?.tag||'')!==prior)return false;
  if(id===bench){
    // Keep the last tag even on bare boards so an old swing cannot fell a rebuild.
    if(kind==='salvage'&&old?.built)yard.plots[id]={tag};
    else if(kind==='build'&&!old?.built)yard.plots[id]={tag,built:true};
    else return false;
  }else if(beds.includes(id)){
    if(!old?.crop&&crops.includes(kind))yard.plots[id]={tag,crop:kind};
    else if(old?.crop&&!old.wet&&kind==='water')yard.plots[id]={tag,crop:old.crop,wet:stamp(age,now)};
    else if(old?.wet&&now-old.wet>=minute&&kind==='harvest:'+old.crop)yard.plots[id]={tag};
    else return false;
  }else{
    if(kind!=='cut'||old&&now-old.cut<regrow(id))return false;
    yard.plots[id]={tag,cut:stamp(age,now)};
  }
  return true;
}

export function syncYard(room,me,data,now){
  const request=data?.yard;
  if(data?.op!=='sync'||!request||typeof request!=='object'||Array.isArray(request)||
      (!Number.isInteger(me)||me<0||me>27))return {changed:false,reply:undefined};
  const yard=room.yard??={rev:0,plots:{},joined:[false,false,false],receipts:[[],[],[]]};
  // Existing family gardens start with three players. Expand in place.
  if(me>=3){yard.joined[me]??=false;yard.receipts[me]??=[];}
  let changed=false;
  if(!yard.joined[me]&&request.seed&&typeof request.seed==='object'&&!Array.isArray(request.seed)){
    plant(yard,request.seed,now);
    yard.joined[me]=true;changed=true;
  }
  const ack=[],receipts=yard.receipts[me];
  // Durable receipts let a client replay an entire lost response even after
  // the other player has changed that same square. Batches are at most 16.
  if(yard.joined[me]&&Array.isArray(request.ops))for(const op of request.ops.slice(0,16)){
    if(!Array.isArray(op)||typeof op[0]!=='string'||!/^[0-9a-f]{16}$/.test(op[0]))continue;
    const tag=op[0];
    let result=receipts.find(r=>r[0]===tag);
    if(!result){
      result=[tag,apply(yard,op,now)];
      receipts.push(result);
      if(receipts.length>48)receipts.shift();
      changed=true;
    }
    ack.push(result);
  }
  if(changed)yard.rev++;
  const reply={rev:yard.rev,joined:yard.joined[me],now};
  if(ack.length)reply.ack=ack;
  if(request.rev!==yard.rev||request.seed||ack.length)reply.plots=yard.plots;
  return {changed,reply};
}
