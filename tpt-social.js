/* Tide Pool Tussle shared online social layer. Requires supabase-social-schema.sql. */
(()=> {
  'use strict';
  const URL='https://xkqsdjjchtlxaywujqsj.supabase.co';
  const KEY='sb_publishable_jTjdhuPh2HAKR0orp5dvnA_fZnibms5';
  const client=window.tptSupabaseClient || window.supabase?.createClient(URL,KEY);
  if(!client){console.error('TPT social: Supabase client unavailable');return;}
  const $=id=>document.getElementById(id);
  const gameProfile=()=>window.tptGameProfile?window.tptGameProfile():({username:'ReefRider',tribe:null});
  let user=null, lobbyRows=[], tribeRows=[], activeTribe=null, presenceChannel=null, feedChannel=null, onlineIds=new Set(), busy=false;
  const blockedWords=['fuck','shit','bitch','asshole','cunt'];
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const notify=s=>{if(typeof window.toast==='function')window.toast(s);else console.info(s)};
  const safeMessage=s=>{
    const t=String(s||'').trim();
    if(!t||t.length>240)return 'Messages must be 1–240 characters.';
    if(/https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\d{7,}/i.test(t))return 'Links and personal contact information are not allowed.';
    if(blockedWords.some(w=>new RegExp('\\b'+w+'\\b','i').test(t)))return 'Please keep chat respectful.';
    return '';
  };
  function addAccountUI(){
    if($('accountOpen')||$('tptSocialAccount'))return;
    const host=document.querySelector('header')||document.body;
    const btn=document.createElement('button');btn.id='tptSocialAccount';btn.className='dark small';btn.textContent='ONLINE ACCOUNT';btn.style.margin='8px';
    host.appendChild(btn);
    const modal=document.createElement('div');modal.id='tptSocialAuth';modal.style.cssText='display:none;position:fixed;inset:0;z-index:9999;background:#001923dd;align-items:center;justify-content:center;padding:16px';
    modal.innerHTML='<div class="card" style="width:min(420px,100%);padding:20px"><h2>Tide Pool Tussle Account</h2><p id="tptAuthStatus" class="tiny muted">Sign in or create an account to use online friends, tribes and chat.</p><label>Email</label><input id="tptAuthEmail" type="email" autocomplete="email" maxlength="254" style="width:100%;margin:6px 0 12px"><label>Password</label><input id="tptAuthPassword" type="password" autocomplete="current-password" style="width:100%;margin:6px 0 12px"><label>Username (new accounts)</label><input id="tptAuthUsername" maxlength="18" style="width:100%;margin:6px 0 12px"><div class="hero-actions"><button id="tptAuthSignIn">SIGN IN</button><button id="tptAuthSignUp" class="secondary">CREATE ACCOUNT</button><button id="tptAuthOut" class="dark">SIGN OUT</button><button id="tptAuthClose" class="dark">CLOSE</button></div><p class="tiny muted">Never share your real name, school, location, phone number, email or passwords in chat.</p></div>';
    document.body.appendChild(modal);
    btn.onclick=()=>{modal.style.display='flex';};
    $('tptAuthClose').onclick=()=>modal.style.display='none';
    $('tptAuthSignIn').onclick=async()=>{const email=$('tptAuthEmail').value.trim(),password=$('tptAuthPassword').value;if(!email||!password){$('tptAuthStatus').textContent='Enter your email and password.';return}busy=true;$('tptAuthStatus').textContent='Signing in…';const {error}=await client.auth.signInWithPassword({email,password});busy=false;$('tptAuthStatus').textContent=error?error.message:'Signed in.';};
    $('tptAuthSignUp').onclick=async()=>{const email=$('tptAuthEmail').value.trim(),password=$('tptAuthPassword').value,username=$('tptAuthUsername').value.trim();if(username.length<3||username.length>18||!/^[A-Za-z0-9_]+$/.test(username)){$('tptAuthStatus').textContent='Username must be 3–18 letters, numbers or underscores.';return}if(password.length<8){$('tptAuthStatus').textContent='Password must be at least 8 characters.';return}busy=true;$('tptAuthStatus').textContent='Creating account…';const {data,error}=await client.auth.signUp({email,password,options:{data:{username}}});busy=false;$('tptAuthStatus').textContent=error?error.message:(data.session?'Account created.':'Check your email to verify your account, then sign in.');};
    $('tptAuthOut').onclick=async()=>{await client.auth.signOut();$('tptAuthStatus').textContent='Signed out.';};
  }
  function addChatPanel(parent,id,title){
    if($(id))return $(id);
    const panel=document.createElement('div');panel.className='card';panel.id=id;panel.style.marginTop='12px';
    panel.innerHTML='<h3>'+title+'</h3><p class="tiny muted">Online chat · 240 characters max · lobby/social areas only</p><div id="'+id+'Feed" class="quickChatFeed" aria-live="polite">Sign in to load chat.</div><form id="'+id+'Form" style="display:flex;gap:6px"><input id="'+id+'Input" maxlength="240" autocomplete="off" placeholder="Write a message…" style="min-width:0;flex:1"><button type="submit">SEND</button></form><p class="tiny muted">No links or personal contact details. Block or report messages that break the rules.</p>';
    parent.appendChild(panel);return panel;
  }
  function mountUI(){
    const lobby=$('lobby');
    if(lobby){const target=lobby.querySelector('.lobby')||lobby;addChatPanel(target,'tptLobbyChat','💬 Lobby Chat');}
    const tribe=$('tribe');
    if(tribe){const card=tribe.querySelector('#tribeChatFeed')?.closest('.card');if(card){const oldFeed=card.querySelector('#tribeChatFeed');if(oldFeed)oldFeed.id='tptTribeChatFeed';const old=card.querySelector('.quickChatChoices');if(old)old.remove();const note=card.querySelector('.quickChatNote');if(note)note.remove();const form=document.createElement('form');form.id='tptTribeChatForm';form.style.cssText='display:flex;gap:6px;margin-top:8px';form.innerHTML='<input id="tptTribeChatInput" maxlength="240" placeholder="Write a tribe message…" style="min-width:0;flex:1"><button type="submit">SEND</button>';card.appendChild(form);const hint=card.querySelector('p.tiny.muted');if(hint)hint.textContent='Online free-text chat · Lobby/social area only';}}
    else {const social=$('social')?.querySelector('.panel');if(social)addChatPanel(social,'tptTribeChat','💬 Tribe Chat');}
    const social=$('social')?.querySelector('.panel');
    if(social&&!$('tptOnlineSocial')){
      const box=document.createElement('div');box.className='card';box.id='tptOnlineSocial';box.style.marginTop='12px';
      box.innerHTML='<h3>Online Friends & Tribes</h3><p id="tptSocialStatus" class="tiny muted">Sign in to use online social features.</p><div class="inputRow"><input id="tptFriendSearch" maxlength="18" placeholder="Find username"><button id="tptFriendFind">SEARCH</button></div><div id="tptFriendResults"></div><h4>Friend requests</h4><div id="tptFriendRequests"></div><h4>Friends</h4><div id="tptFriends"></div><hr><h4>Tribes</h4><div class="inputRow"><input id="tptTribeName" maxlength="30" placeholder="Tribe name"><input id="tptTribeTag" maxlength="8" placeholder="TAG"><button id="tptTribeCreate">CREATE</button></div><div class="inputRow"><input id="tptTribeJoinTag" maxlength="8" placeholder="Join by tag"><button id="tptTribeJoin">JOIN</button></div><div id="tptTribeInfo"></div>';
      social.appendChild(box);
    }
  }
  function profileName(){return user?.user_metadata?.username||gameProfile().username||'ReefRider';}
  async function ensureSocialProfile(){
    if(!user)return;
    const username=String(user.user_metadata?.username||profileName()).trim();
    if(username.length<3||username.length>18||!/^[A-Za-z0-9_]+$/.test(username)){notify('Choose a valid username in your profile before using online social features.');return}
    const {error}=await client.from('social_profiles').upsert({user_id:user.id,username,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    if(error){console.warn('Social profile setup:',error.message);notify('Online profile setup: '+error.message);}
  }
  async function sendMessage(channelKind,body,tribeId){
    if(!user){notify('Sign in to chat.');return}
    const problem=safeMessage(body);if(problem){notify(problem);return}
    const {error}=await client.from('chat_messages').insert({channel_kind:channelKind,tribe_id:tribeId||null,sender_id:user.id,body:String(body).trim()});
    if(error){notify(error.message);return}
    const input=$(channelKind==='lobby'?'tptLobbyChatInput':'tptTribeChatInput');if(input)input.value='';
  }
  function renderFeed(id,rows){
    const feed=$(id);if(!feed)return;feed.replaceChildren();
    if(!rows.length){const p=document.createElement('p');p.className='tiny muted';p.textContent='No messages yet. Start the conversation!';feed.appendChild(p);return}
    rows.forEach(row=>{
      const line=document.createElement('div');line.className='tiny';line.style.cssText='padding:5px 2px;border-bottom:1px solid #ffffff18';
      const name=row.social_profiles?.username||'Player';
      const strong=document.createElement('b');strong.textContent=name+': ';
      const msg=document.createElement('span');msg.textContent=row.body;
      const actions=document.createElement('span');actions.style.cssText='float:right;display:flex;gap:4px';
      if(row.sender_id!==user?.id){
        const report=document.createElement('button');report.className='small dark';report.textContent='REPORT';report.onclick=()=>reportMessage(row);
        const block=document.createElement('button');block.className='small dark';block.textContent='BLOCK';block.onclick=()=>blockUser(row.sender_id);
        actions.append(report,block);
      }
      line.append(strong,msg,actions);feed.appendChild(line);
    });
    feed.scrollTop=feed.scrollHeight;
  }
  async function loadLobbyChat(){
    if(!user){renderFeed('tptLobbyChatFeed',[]);return}
    const {data,error}=await client.from('chat_messages').select('id,sender_id,body,created_at,social_profiles(username)').eq('channel_kind','lobby').order('created_at',{ascending:false}).limit(40);
    if(error){console.warn(error.message);return}lobbyRows=(data||[]).reverse();renderFeed('tptLobbyChatFeed',lobbyRows);
  }
  async function loadTribeChat(){
    if(!user||!activeTribe){renderFeed('tptTribeChatFeed',[]);return}
    const {data,error}=await client.from('chat_messages').select('id,sender_id,body,created_at,social_profiles(username)').eq('channel_kind','tribe').eq('tribe_id',activeTribe.id).order('created_at',{ascending:false}).limit(40);
    if(error){console.warn(error.message);return}tribeRows=(data||[]).reverse();renderFeed('tptTribeChatFeed',tribeRows);
  }
  async function reportMessage(row){
    if(!user)return;const reason=window.prompt('Report reason: spam, bullying, inappropriate, personal_info, or other','other');if(!reason)return;
    const allowed=['spam','bullying','inappropriate','personal_info','other'];const r=allowed.includes(reason.trim().toLowerCase())?reason.trim().toLowerCase():'other';
    const {error}=await client.from('chat_reports').insert({reporter_id:user.id,message_id:row.id,reported_user_id:row.sender_id,reason:r});
    notify(error?'Could not send report: '+error.message:'Report submitted. Thank you.');
  }
  async function blockUser(id){
    if(!user||!id||!window.confirm('Block this player? Their messages will be hidden from you.'))return;
    const {error}=await client.from('user_blocks').upsert({blocker_id:user.id,blocked_id:id});
    notify(error?'Could not block player: '+error.message:'Player blocked.');await loadLobbyChat();await loadTribeChat();
  }
  async function loadFriends(){
    if(!user)return;
    const {data:requests}=await client.from('friend_requests').select('id,sender_id,status,social_profiles!friend_requests_sender_id_fkey(username)').eq('receiver_id',user.id).eq('status','pending');
    const rq=$('tptFriendRequests');if(rq){rq.replaceChildren();(requests||[]).forEach(r=>{const row=document.createElement('div');row.className='stat';const name=document.createElement('span');name.textContent=r.social_profiles?.username||'Player';const accept=document.createElement('button');accept.className='small';accept.textContent='ACCEPT';accept.onclick=async()=>{const {error}=await client.from('friend_requests').update({status:'accepted'}).eq('id',r.id);if(error)notify(error.message);loadFriends()};const decline=document.createElement('button');decline.className='small dark';decline.textContent='DECLINE';decline.onclick=async()=>{const {error}=await client.from('friend_requests').update({status:'declined'}).eq('id',r.id);if(error)notify(error.message);await loadFriends()};row.append(name,accept,decline);rq.appendChild(row)})}
    const {data:links}=await client.from('friendships').select('user_low,user_high').or('user_low.eq.'+user.id+',user_high.eq.'+user.id);
    const ids=(links||[]).map(x=>x.user_low===user.id?x.user_high:x.user_low);
    const {data:people}=ids.length?await client.from('social_profiles').select('user_id,username').in('user_id',ids):{data:[]};
    const list=$('tptFriends');if(list){list.replaceChildren();(people||[]).forEach(p=>{const row=document.createElement('div');row.className='stat';const label=document.createElement('span');label.textContent=(onlineIds.has(p.user_id)?'🟢 ':'⚪ ')+p.username+(onlineIds.has(p.user_id)?' · ONLINE':' · OFFLINE');const remove=document.createElement('button');remove.className='small dark';remove.textContent='REMOVE';remove.onclick=async()=>{const low=user.id<p.user_id?user.id:p.user_id,high=user.id<p.user_id?p.user_id:user.id;const {error}=await client.from('friendships').delete().eq('user_low',low).eq('user_high',high);if(error)notify(error.message);loadFriends()};row.append(label,remove);list.appendChild(row)})}
  }
  async function searchFriend(){
    if(!user){notify('Sign in first.');return}
    const q=$('tptFriendSearch').value.trim();if(q.length<3){notify('Enter at least 3 characters.');return}
    const {data,error}=await client.from('social_profiles').select('user_id,username').ilike('username',q).neq('user_id',user.id).limit(1);
    const out=$('tptFriendResults');out.replaceChildren();if(error){notify(error.message);return}
    if(!data?.length){out.textContent='No exact username found.';return}
    const p=data[0],row=document.createElement('div');row.className='stat';const label=document.createElement('span');label.textContent=p.username;const add=document.createElement('button');add.className='small';add.textContent='SEND REQUEST';add.onclick=async()=>{const {error:e}=await client.from('friend_requests').insert({sender_id:user.id,receiver_id:p.user_id});notify(e?e.message:'Friend request sent.');};row.append(label,add);out.appendChild(row);
  }
  async function loadTribe(){
    if(!user)return;
    const {data:membership}=await client.from('tribe_members').select('tribe_id,role,tribes(id,name,tag)').eq('user_id',user.id).limit(1).maybeSingle();
    activeTribe=membership?.tribes?{...membership.tribes,role:membership.role}:null;
    const info=$('tptTribeInfo');if(info){info.replaceChildren();if(activeTribe){const p=document.createElement('p');p.textContent=activeTribe.name+'  #'+activeTribe.tag+' · '+activeTribe.role;const leave=document.createElement('button');leave.className='small dark';leave.textContent='LEAVE TRIBE';leave.onclick=async()=>{const {error}=await client.from('tribe_members').delete().eq('tribe_id',activeTribe.id).eq('user_id',user.id);if(error)notify(error.message);activeTribe=null;await loadTribe();};info.append(p,leave)}else info.textContent='You are not in a tribe.'}
    if($('tribePageName')){if(activeTribe){$('tribePageName').textContent=activeTribe.name;$('tribePageDetails').textContent='Tag: #'+activeTribe.tag+' · '+activeTribe.role;}else{$('tribePageName').textContent='NO TRIBE';$('tribePageDetails').textContent='Join or create a tribe from Friends & Tribes.'}}
    if(activeTribe){const {data:members}=await client.from('tribe_members').select('role,social_profiles(username)').eq('tribe_id',activeTribe.id);const roster=$('tribePageMembers');if(roster)roster.innerHTML=(members||[]).map(m=>'<div class="stat"><span>👤 '+esc(m.social_profiles?.username||'Player')+'</span><b>'+esc(m.role)+'</b></div>').join('')}
    await loadTribeChat();
  }
  async function createTribe(){
    if(!user){notify('Sign in first.');return}
    const name=$('tptTribeName').value.trim();let tag=$('tptTribeTag').value.trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,8);
    if(!tag)tag=name.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,8);
    if(name.length<3||name.length>30||tag.length<2){notify('Enter a tribe name (3–30 characters) and tag (2–8 letters/numbers).');return}
    const {error}=await client.from('tribes').insert({name,tag,created_by:user.id});
    if(error){notify(error.message);return}notify('Tribe created!');await loadTribe();
  }
  async function joinTribe(){
    if(!user){notify('Sign in first.');return}
    const tag=$('tptTribeJoinTag').value.trim().replace(/^#/,'').toUpperCase();
    const {data:tribe,error}=await client.from('tribes').select('id').eq('tag',tag).maybeSingle();
    if(error||!tribe){notify(error?.message||'No tribe found with that tag.');return}
    const {error:e}=await client.from('tribe_members').insert({tribe_id:tribe.id,user_id:user.id});
    if(e){notify(e.message);return}notify('Joined tribe!');await loadTribe();
  }
  async function setupPresence(){
    if(presenceChannel){await client.removeChannel(presenceChannel);presenceChannel=null}
    if(!user)return;
    presenceChannel=client.channel('tpt-online-users',{config:{presence:{key:user.id}}});
    presenceChannel.on('presence',{event:'sync'},()=>{onlineIds=new Set(Object.keys(presenceChannel.presenceState()));const s=$('tptSocialStatus');if(s)s.textContent='Online · '+onlineIds.size+' player(s) online';loadFriends();});
    presenceChannel.subscribe(async status=>{if(status==='SUBSCRIBED')await presenceChannel.track({username:profileName(),online_at:new Date().toISOString()})});
  }
  async function onUser(next){
    user=next||null;
    const accountBtn=$('tptSocialAccount');if(accountBtn)accountBtn.textContent=user?'ONLINE: '+profileName():'ONLINE ACCOUNT';
    if(window.tptCurrentUser&&window.tptCurrentUser()?.id!==user?.id){/* Real Game auth is the source of truth. */}
    if(!user){if(presenceChannel){await client.removeChannel(presenceChannel);presenceChannel=null}activeTribe=null;renderFeed('tptLobbyChatFeed',[]);renderFeed('tptTribeChatFeed',[]);const s=$('tptSocialStatus');if(s)s.textContent='Sign in to use online social features.';return}
    await ensureSocialProfile();await setupPresence();await loadLobbyChat();await loadFriends();await loadTribe();
  }
  // Shield active chat fields from any game-level keyboard shortcuts.
  // Use both the event path and activeElement so typing remains safe even if
  // the browser reports a retargeted event during focus changes.
  function protectChatTyping(){
    const isChatField=node=>!!(node&&node.nodeType===1&&node.matches&&node.matches('#tptLobbyChatInput,#tptTribeChatInput'));
    const isChatEvent=e=>{
      const active=document.activeElement;
      if(isChatField(active))return true;
      const path=typeof e.composedPath==='function'?e.composedPath():[e.target];
      return path.some(isChatField);
    };
    ['keydown','keyup'].forEach(type=>window.addEventListener(type,e=>{
      if(isChatEvent(e))e.stopImmediatePropagation();
    },true));
  }
  function bind(){
    addAccountUI();mountUI();
    $('tptLobbyChatForm')?.addEventListener('submit',e=>{e.preventDefault();sendMessage('lobby',$('tptLobbyChatInput').value,null)});
    $('tptTribeChatForm')?.addEventListener('submit',e=>{e.preventDefault();if(!activeTribe){notify('Join a tribe before chatting.');return}sendMessage('tribe',$('tptTribeChatInput').value,activeTribe.id)});
    document.querySelectorAll('[data-tribe-chat]').forEach(b=>b.remove());
    $('tptFriendFind')?.addEventListener('click',searchFriend);
    $('tptTribeCreate')?.addEventListener('click',createTribe);
    $('tptTribeJoin')?.addEventListener('click',joinTribe);
    if($('tptTribeChatForm')&&!$('tptTribeChatInput')){const inp=document.createElement('input');inp.id='tptTribeChatInput';inp.maxLength=240;inp.placeholder='Write a tribe message…';$('tptTribeChatForm').prepend(inp)}
  }
  async function start(){
    protectChatTyping();
    bind();
    const {data:{session}}=await client.auth.getSession();user=session?.user||null;
    if(window.tptCurrentUser){const real=window.tptCurrentUser();if(real)user=real}
    await onUser(user);
    client.auth.onAuthStateChange((_event,session)=>{setTimeout(()=>onUser(session?.user||null),0)});
    feedChannel=client.channel('tpt-chat-updates').on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages'},payload=>{
      if(payload.new.channel_kind==='lobby')loadLobbyChat();
      if(payload.new.channel_kind==='tribe'&&activeTribe?.id===payload.new.tribe_id)loadTribeChat();
    }).subscribe();
    // Keep social screens updated when returning from another lobby screen.
    const tribeScreen=$('tribe');if(tribeScreen&&window.MutationObserver){new MutationObserver(()=>{if(tribeScreen.classList.contains('active'))loadTribe()}).observe(tribeScreen,{attributes:true,attributeFilter:['class']})}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
  window.tptSocial={refresh:()=>onUser(user),client};
})();