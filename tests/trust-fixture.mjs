// Use exactly the same invitation, reply and issuer checks as two installations.
export const profile=name=>({name,sex:'Female',appearance:{skin:'#a67243',eyes:'#302a36',hair:11,hairColor:'#302818'}});
export async function link(post,sender,key,role,contact,name=role==='ramya'?'Ramya':'Mei'){
  const {ticket}=await post(sender,'trust-invite',{family:true,role,contact,profile:profile(name)});
  const {proof}=await post(key,'trust-claim',{family:true,ticket});
  return post(sender,'trust-confirm',{family:true,ticket,proof,checked:true});
}
