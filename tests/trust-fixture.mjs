import {porch as publicPorch} from '../ancestral/porch.mjs';
// Populate legacy account and pair fixtures directly on the in-memory object.
// Deployed requests always pass through publicPorch, which has retired these routes.
export async function porch(request,env){
  if(request.method==='POST'){
    const data=await request.clone().json();
    if(['trust-invite','trust-claim','trust-confirm','invite','knock','accept'].includes(data.op))
      return env.ANCESTRAL_PORCH.getByName(data.family?'family:v1':data.id)
        .fetch('https://porch.local/',{method:'POST',body:JSON.stringify(data)});
  }
  return publicPorch(request,env);
}
// Use exactly the same invitation, reply and issuer checks as two installations.
export const profile=name=>({name,sex:'Female',appearance:{skin:'#a67243',eyes:'#302a36',hair:11,hairColor:'#302818'}});
export async function link(post,sender,key,role,contact,name=role==='ramya'?'Ramya':'Mei'){
  const {ticket}=await post(sender,'trust-invite',{family:true,role,contact,profile:profile(name)});
  const {proof}=await post(key,'trust-claim',{family:true,ticket});
  return post(sender,'trust-confirm',{family:true,ticket,proof,checked:true});
}
