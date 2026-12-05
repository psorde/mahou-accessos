# Prova de les pantalles amb Chromium i una càmera simulada que mostra un QR.
import subprocess, json, sys, time, urllib.request
from playwright.sync_api import sync_playwright
BASE='http://localhost:8787'
def post(path, body, token=None):
    req=urllib.request.Request(BASE+path, data=json.dumps(body).encode(), method='POST', headers={'content-type':'application/json', **({'authorization':'Bearer '+token} if token else {})})
    return json.load(urllib.request.urlopen(req))
admin=post('/api/login',{'pin':'9999'})['token']
post('/api/admin/erase',{'confirm':'ESBORRAR'},admin)
r=post('/api/register',{'name':'Núria Camps Roca','company':'Hotel Sol Naixent','email':'nuria@exemple.cat','needs':'Bucle d\'inducció','consent':True})
payload=r['payload']; print('payload',payload)
# Imatge del QR -> vídeo MJPEG per a la càmera simulada
import segno
q=segno.make(payload,error='m'); q.save('/tmp/qr.png',scale=14,border=4)
from PIL import Image
im=Image.open('/tmp/qr.png').convert('RGB'); W=640; canvas=Image.new('RGB',(W,480),'white'); im=im.resize((420,420),Image.NEAREST); canvas.paste(im,(110,30)); canvas.save('/tmp/frame.jpg')
subprocess.run('ffmpeg -y -loglevel error -loop 1 -i /tmp/frame.jpg -t 8 -r 10 -pix_fmt yuvj420p /tmp/cam.mjpeg',shell=True,check=True)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-video-capture=/tmp/cam.mjpeg'])
    ctx=b.new_context(viewport={'width':420,'height':900},permissions=['camera'])
    pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None)
    # 1 ticket
    pg.goto(BASE+'/ticket.html#'+payload); pg.wait_for_selector('#ok:not(.hidden)'); print('ticket:',pg.inner_text('#who'),'|',pg.inner_text('#turn')); pg.screenshot(path='/tmp/ui_ticket.png')
    # 2 scanner
    pg.goto(BASE+'/scan.html'); pg.fill('#pin','1234'); pg.click('#btnLogin'); pg.wait_for_selector('#app:not(.hidden)')
    pg.wait_for_selector('#ov:not(.hidden)',timeout=15000); print('overlay:',pg.inner_text('#ov').replace('\n',' | '))
    pg.screenshot(path='/tmp/ui_scan_ok.png'); pg.click('#ovOk')
    pg.wait_for_selector('#ov:not(.hidden)',timeout=15000); print('overlay 2 (repetit):',pg.inner_text('#ov').replace('\n',' | ')[:160]); pg.screenshot(path='/tmp/ui_scan_dup.png'); pg.click('#ovOk')
    # 3 offline: nou convidat registrat, roster ja descarregat? refresquem
    r2=post('/api/register',{'name':'Pol Vidal Gil','company':'Bars del Port','email':'pol@exemple.cat','consent':True})
    pg.check('#sim'); pg.wait_for_timeout(300)
    pg.fill('#manual',r2['payload']); pg.click('#goManual'); pg.wait_for_selector('#ov:not(.hidden)'); print('offline sense roster nou:',pg.inner_text('#ov').split('\n')[0]); pg.click('#ovOk')
    pg.uncheck('#sim'); pg.wait_for_timeout(500); pg.click('#syncNow'); pg.wait_for_timeout(800)
    pg.check('#sim'); pg.wait_for_timeout(200)
    pg.fill('#manual',r2['payload']); pg.click('#goManual'); pg.wait_for_selector('#ov:not(.hidden)'); print('offline amb roster:',pg.inner_text('#ov').split('\n')[0], '|', pg.inner_text('#pend')); pg.screenshot(path='/tmp/ui_offline.png'); pg.click('#ovOk')
    # context offline real
    ctx.set_offline(True)
    pg.fill('#manual',payload); pg.click('#goManual'); pg.wait_for_selector('#ov:not(.hidden)'); print('offline real, QR ja llegit:',pg.inner_text('#ov').split('\n')[0]); pg.click('#ovOk')
    ctx.set_offline(False); pg.uncheck('#sim'); pg.click('#syncNow'); pg.wait_for_timeout(1000); print('sync:',pg.inner_text('#syncMsg'),'|',pg.inner_text('#pend'))
    # 4 admin
    pg2=ctx.new_page(); pg2.set_viewport_size({'width':1200,'height':1000}); pg2.goto(BASE+'/admin.html'); pg2.fill('#pin','9999'); pg2.click('#btnLogin'); pg2.wait_for_selector('#app:not(.hidden)'); pg2.wait_for_timeout(800)
    print('admin:',pg2.inner_text('#kIn'),pg2.inner_text('#kCap')); pg2.screenshot(path='/tmp/ui_admin.png',full_page=True)
    print('errors:',errs)
    b.close()
