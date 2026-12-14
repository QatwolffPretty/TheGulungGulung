// Runs only on server. Invoke via INSERT webhook and recurring retry cron.
Deno.serve(async (req) => {
  const secret = Deno.env.get('TGG_NOTIFY_SECRET');
  if (req.method !== 'POST' || !secret || req.headers.get('x-tgg-secret') !== secret) return new Response('Unauthorized', {status: 401});
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const bot = Deno.env.get('TELEGRAM_BOT_TOKEN');
  const chat = Deno.env.get('TELEGRAM_CHAT_ID');
  if (!url || !key || !bot || !chat) return new Response('Missing server configuration', {status: 503});
  const headers = {apikey:key, Authorization:`Bearer ${key}`, 'Content-Type':'application/json'};
  const claim = await fetch(`${url}/rest/v1/rpc/claim_notifications`, {method:'POST', headers, body:'{}'});
  if (!claim.ok) return new Response('Could not claim notifications', {status: 502});
  const rows = await claim.json();
  const results = await Promise.allSettled(rows.map(async (o: {id:string,total:number,channel:string,requested_date:string}) => {
    // No names, addresses or phone numbers sent to Telegram.
    const text = `THE GULUNG GULUNG · NEW ORDER\nRef: ${o.id}\nChannel: ${o.channel}\nAmount: RM${Number(o.total).toFixed(2)}\nRequested: ${o.requested_date}\nOpen the private admin dashboard to review.`;
    const send = await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({chat_id:chat,text}), signal:AbortSignal.timeout(12000)});
    const payload = await send.json();
    if (!send.ok || !payload.ok) throw new Error('Telegram delivery failed');
    const mark = await fetch(`${url}/rest/v1/orders?id=eq.${encodeURIComponent(o.id)}`, {method:'PATCH',headers,body:JSON.stringify({notified_at:new Date().toISOString()})});
    if(!mark.ok) throw new Error('Notification acknowledgment failed');
  }));
  const failed=results.filter(r=>r.status==='rejected').length;
  return Response.json({claimed:rows.length,failed}, {status: failed?502:200});
});
