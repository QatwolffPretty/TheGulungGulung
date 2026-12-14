from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import json,uuid
from pathlib import Path
root=str(Path(__file__).resolve().parents[1] / 'public')

settings=dict(id=1,headline='Good things roll.',description='Fresh rolls',announcement='Daily pre-orders',location='Ampang',terms='Pre-order 2 days.',whatsapp='60123456789',qr_url='assets/logo.png',shop_open=True)
products=[dict(id=1,name='Ayam',category='Basic',rolls=1,price=3.5,image='assets/ayam.webp',available=True)]
orders=[]; ingredients=[dict(id=1,name='Rice paper',pack_cost=8,usable_qty=40,unit='pcs')]; recipes=[dict(product_id=1,ingredient_id=1,qty=1)]; costs=[dict(product_id=1,extra_cost=1.9,overhead=0,target_margin=40)]; expenses=[]
def handle(url,method,body):
 p=url.split('.supabase.co',1)[-1]; body=body or {};result=None
 if p.startswith('/auth/v1/token'):result={'access_token':'mock'}
 elif p.endswith('/rpc/is_admin'):result=True
 elif p.endswith('/rpc/place_order'):
  id=str(uuid.uuid4());token=str(uuid.uuid4());qty=body['p_items'][0]['qty'];o=dict(id=id,tracking_token=token,customer=body['p_customer'],phone=body['p_phone'],requested_date=body['p_date'],fulfilment=body['p_method'],notes='',channel=body['p_channel'],items=[dict(category='Basic',name='Ayam',qty=qty)],total=products[0]['price']*qty,cogs=2.1*qty,status='Pending payment',payment_ref='',paid_at=None,notified_at=None);orders.append(o);result=dict(id=id,token=token,total=o['total'],status=o['status'])
 elif p.endswith('/rpc/track_order'):result=next((o for o in orders if o['id']==body['p_id'] and o['tracking_token']==body['p_token']),None)
 elif p.endswith('/rpc/submit_payment'):orders[0].update(status='Payment review',payment_ref=body['p_ref'])
 elif p.endswith('/rpc/update_order'):orders[0]['status']=body['p_status'];orders[0]['paid_at']='now'
 elif p.endswith('/rpc/save_recipe'):costs[0].update(extra_cost=body['p_extra'],overhead=body['p_overhead'],target_margin=body['p_margin']);recipes[:]=[dict(product_id=1,**x) for x in body['p_rows']]
 else:
  t=p.split('/rest/v1/')[-1].split('?')[0]; db={'settings':[settings],'products':products,'orders':orders,'ingredients':ingredients,'recipes':recipes,'product_costs':costs,'expenses':expenses};result=db[t]
  if method=='PATCH':result[0].update(body);result=None
  if method=='POST':result.append(body);result=None
 return result
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);ctx=browser.new_context(viewport={'width':390,'height':844});ctx.expose_function('mockapi',handle);ctx.set_default_timeout(4000);errors=[]
 def mount(page,file):
  html=Path(root,file).read_text();js=Path(root,'app.js').read_text();css=Path(root,'style.css').read_text();html=html.replace('<link rel="stylesheet" href="style.css">','<style>'+css+'</style>').replace('<script defer src="config.js"></script><script defer src="app.js"></script>','');html=html.replace('</body>',"<script>window.TGG_CONFIG={url:'https://mock.supabase.co',key:'sb_publishable_mock'};window.fetch=async(u,o={})=>new Response(JSON.stringify(await mockapi(u,o.method||'GET',o.body?JSON.parse(o.body):null)),{status:200});if(!crypto.randomUUID)crypto.randomUUID=()=> '00000000-0000-4000-8000-'+String(Math.random()).slice(2,14).padEnd(12,'0');</script><script>"+js+'</script></body>');page.set_content(html,wait_until='domcontentloaded')
 p=ctx.new_page();p.on('pageerror',lambda e:(errors.append(str(e)),print(e,flush=True)))
 mount(p,"index.html");p.get_by_text('+ Add to bag').click();p.locator('[name=customer]').fill('Test User');p.locator('[name=phone]').fill('0123456789');date=p.locator('[name=date]').get_attribute('min');p.locator('[name=date]').fill(date);p.locator('[type=checkbox]').check();p.get_by_text('Submit pre-order').click();p.get_by_text('Order received · RM3.50').wait_for();p.locator('[name=ref]').fill('test123');p.get_by_text('Submit payment reference').click();p.get_by_text('Payment reference submitted for review.').wait_for();assert orders[0]['status']=='Payment review'
 a=ctx.new_page();a.on('pageerror',lambda e:errors.append(str(e)));mount(a,"admin.html");a.locator('[name=email]').fill('test@example.com');a.locator('[name=password]').fill('testpassword');a.get_by_text('Sign in securely').click();a.get_by_text('Verify cleared payment').wait_for();a.on('dialog',lambda d:d.accept());a.get_by_text('Verify cleared payment').click();a.get_by_text('Mark delivered / collected').click();a.locator('#orderlist').get_by_text('Delivered',exact=True).wait_for();assert orders[0]['status']=='Delivered'
 p.get_by_text('Check status').click();p.locator('#trackingresult').get_by_text('Delivered',exact=True).wait_for();a.get_by_role('button',name='Costing').click();a.get_by_text('Direct cost RM2.10 · Full cost RM2.10 · Target price RM3.50').wait_for();a.locator('[name=target_margin]').fill('50');a.get_by_text('Target price RM4.20',exact=False).wait_for();a.get_by_text('Save recipe & target').click();a.get_by_text('Recipe and pricing target saved.').wait_for();a.get_by_role('button',name='P&L',exact=True).click();a.get_by_text('Estimated net profit / loss').wait_for();a.get_by_role('button',name='Website',exact=True).click();a.locator('[name=headline]').fill('Fresh from the kitchen');a.get_by_text('Publish changes').click();a.get_by_text('Website content published.').wait_for();p=ctx.new_page();mount(p,"index.html");p.get_by_text('Fresh from the kitchen').wait_for();assert not errors, errors
 print('PASS: mobile storefront, checkout, payment reference, admin login, order status, cross-page tracking, pricing calculator, CMS; mocked API. No page errors.');browser.close()

