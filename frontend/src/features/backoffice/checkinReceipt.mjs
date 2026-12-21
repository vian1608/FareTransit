// Capture once per explicit open. Never use a later poll as the read set.
export async function acknowledge(feed,post){
 if(feed.readOnly||!feed.unreadCount)return;
 if(!feed.account||feed.snapshot?.length!==feed.unreadCount)throw Error('Refresh notifications to get the latest unread count.');
 for(let i=0;i<feed.snapshot.length;i+=500){
  await post('/checkin-notifications/acknowledge',{account:feed.account,snapshot:feed.snapshot.slice(i,i+500)});
 }
}
export function optimisticRead(feed){
 if(feed.readOnly||!feed.unreadCount||feed.snapshot?.length!==feed.unreadCount)return feed;
 const ids=new Map(feed.snapshot.map(item=>[item.id,item.generation]));
 return {...feed,unreadCount:0,snapshot:[],items:feed.items.map(item=>
  !item.read_at&&ids.get(item.id)===item.generation?{...item,read_at:new Date().toISOString()}:item)};
}
