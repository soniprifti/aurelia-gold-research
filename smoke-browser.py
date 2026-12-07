"""Offline Chromium smoke test. Install Playwright and provide Chromium."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, time
from urllib.parse import urlparse, parse_qs

root = Path(__file__).parent / 'public'
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kw):
        super().__init__(*args, directory=root, **kw)
    def log_message(self, *_): pass
server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
Thread(target=server.serve_forever, daemon=True).start()
addr = f'http://127.0.0.1:{server.server_port}'
now = int(time.time()*1000)
candles=[dict(time=now+i*300000,open=101+i,high=103+i,low=100+i,close=(102 if i%2==0 else 100.5)+i) for i in range(10)]
eth=dict(id='gx8-ETHUSD-5m-1777777777000-long',symbol='ETHUSD',side='long',status='confirmed',createdAt=now,expiresAt=now+300000,entered=True,plan=dict(entry=102,stop=98,target=110),reason='The 5-minute candle closed above the prior high; 4/5 checks align.',checks=[dict(interval='1h',aligned=True),dict(interval='4h',aligned=True)],candles=candles)
old=dict(eth,id='gx8-SOLUSD-5m-1777777777000-short',symbol='SOLUSD',side='short',status='history',archiveReason='Entry window expired.')
watch=dict(id='gx9-watch-ADAUSD-1777777777000-short',symbol='ADAUSD',side='short',stage='watch',status='watching',createdAt=now,expiresAt=now+300000,trigger=100,plan=dict(entry=100,stop=105,target=90))
state={'scan':'ready','signals':[eth,old],'preview':dict(symbol='SOLUSD',price=123.45,candles=candles,checkedAt=now,reason='No aligned watch yet.')}
requests=[]
pending_higher=[]
hold_higher=False
def route(r):
    u=r.request.url
    if u==addr+'/api/robot':
        requests.append('dashboard-data')
        return r.fulfill(json=dict(enabled=True,marketCount=750,scannedCount=71,catalog='ready',watchingCount=2,activeConfirmedCount=1,trades=[],lastScan=now,totals={},signals=state['signals'],preview=state['preview'],scans=[dict(symbol='ETHUSD',state=state['scan'],checked_at=now)]))
    if '/api/robot/signal/' in u:
        return r.fulfill(json={x['id']:x for x in [eth,old,watch]}[u.split('/')[-1]])
    if u.startswith(addr):return r.continue_()
    headers={'access-control-allow-origin':'*'}
    if 'kraken.com' in u:
        if '/AssetPairs' in u:
            return r.fulfill(headers=headers,json={'error':[],'result':{k:dict(status='online',wsname=f'{i}/USD',altname=k) for k,i in [('XBTUSD','XBT'),('ETHUSD','ETH'),('SOLUSD','SOL')]}})
        requests.append(u)
        if '/Ticker' in u:return r.fulfill(headers=headers,json={'error':[],'result':{'SOLUSD':{'a':['100.1'],'b':['100'],'c':['100']}}})
        minutes=int(parse_qs(urlparse(u).query).get('interval',['5'])[0])
        step=minutes*60
        t=int(time.time())//step*step
        response={'error':[],'result':{'SOLUSD':[[t-i*step,'100','101','99','100','100','10','3'] for i in range(150,-1,-1)],'last':1}}
        if hold_higher and 'pair=SOLUSD' in u and minutes==15:
            pending_higher.append((r,headers,response))
            return
        return r.fulfill(headers=headers,json=response)
    if 'biquote.io' in u:return r.fulfill(headers=headers,json=[])
    return r.abort()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('GRACEX_BROWSER'),args=['--no-sandbox'])
    ctx=browser.new_context(viewport={'width':390,'height':780},is_mobile=True,has_touch=True)
    saved=[dict(id='legacy-case-1',symbol='EURUSD',assetClass='Forex',interval='5m',side='LONG',status='CLOSED',automatic=True,entry=1.1,stop=1.09,target=1.12,initialStop=1.09,initialRisk=.01,exit=1.12,exitReason='TAKE PROFIT',pnlR=2,pnlPct=1,openedAt='2026-11-01T00:00:00Z',closedAt='2026-11-01T00:05:00Z'), {'id':'unreadable-old-record'}]
    import json
    key='gracex.private.live.v1.paperTrades.v1'
    ctx.add_init_script("if (!localStorage.getItem("+json.dumps(key)+")) localStorage.setItem("+json.dumps(key)+","+json.dumps(json.dumps(saved))+");")
    ctx.add_init_script("localStorage.setItem('gx8-welcome',"+json.dumps(json.loads((root/'release.json').read_text())['version'])+");")
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.route('**/*',route)
    page.goto(addr+'/index.html')
    # New release notice appears once and should not disrupt the feed.
    done=page.locator('#gx-update-sheet[open] [data-gx-close]')
    if done.count(): done.first.click()
    expect(page.get_by_role('heading',name='Latest Signals')).to_be_visible()
    expect(page.locator('#gx13-activity')).to_have_text('Watching 2 · 1 currently confirmed')
    page.get_by_role('button',name='Feed status',exact=True).tap()
    expect(page.locator('#gx-runtime-sheet')).to_be_visible()
    expect(page.locator('#gx16-feed-shared')).to_contain_text('Last checked ETHUSD')
    expect(page.locator('#gx16-feed-counts')).to_contain_text('Watching 2')
    page.locator('#gx-runtime-sheet button[data-gx-close]').tap()

    page.evaluate("window.__refreshDidNotReload = 'still-here'")
    with page.expect_request(lambda r:r.url==addr+'/api/robot'):
        page.get_by_role('button',name='Refresh data',exact=True).tap()
    expect(page.locator('#gx15-refresh-note')).to_have_text('Refreshed here.')
    assert page.evaluate("window.__refreshDidNotReload")== 'still-here'

    expect(page.locator('.rail-label')).to_have_text(['Signals','History','Practice'])
    expect(page.locator('#gx10-spotlight svg')).to_be_visible()
    expect(page.locator('#gx10-spotlight .gx-candle-body.gx-candle-up').first).to_have_css('fill','rgb(16, 28, 33)')
    expect(page.locator('#gx10-spotlight .gx-candle-body.gx-candle-down').first).to_have_css('fill','rgb(246, 149, 135)')
    expect(page.locator('#gx10-spotlight')).to_contain_text('Latest confirmed signal')
    expect(page.locator('#gx9-feed button')).to_have_count(1)
    expect(page.locator('#gx9-feed button').first).to_contain_text('ETHUSD')
    expect(page.locator('#gx9-feed .gx9-line').first).to_have_css('display','flex')
    expect(page.locator('#gx9-feed')).not_to_contain_text('BTCUSD')
    page.locator('#gx9-feed button').first.tap()
    expect(page.locator('#gx9-detail-title')).to_have_text('ETHUSD · BUY')
    expect(page.locator('#gx9-detail-body figure svg')).to_be_visible()
    page.locator('#gx9-detail summary').tap()
    expect(page.get_by_text('4h: aligned',exact=True)).to_be_visible()
    page.locator('#gx9-detail button[data-gx-close]').tap()
    page.get_by_role('link',name='History',exact=True).tap()
    expect(page.locator('#gx9-history button')).to_contain_text('Entry window expired.')
    page.locator('.gx12-archive summary').tap()
    expect(page.locator('.gx12-archive')).to_contain_text('8 completed trades across 288 five-minute candles')
    expect(page.locator('.gx12-archive')).to_contain_text('4 / 4')
    page.locator('#gx12-open-replay').tap()
    expect(page.locator('#gx-analyzer-detail-0')).to_be_visible()
    expect(page.locator('#historical-replay')).to_have_attribute('open','')
    page.locator('#gx-analyzer-detail-0 button[data-gx-close]').first.tap()

    page.get_by_role('button',name='Older trades on this device').tap()
    expect(page.locator('#gx-trades-sheet')).to_be_visible()
    expect(page.locator('#journal-list')).to_contain_text('EURUSD')
    expect(page.locator('#journal-list')).to_contain_text('original data was left untouched')
    assert json.loads(page.evaluate('(key)=>localStorage.getItem(key)',key))==saved
    page.locator('#gx-trades-sheet [data-gx-close]').tap()
    page.get_by_role('link',name='Practice',exact=True).tap()
    expect(page.get_by_role('heading',name='Practice',exact=True)).to_be_visible()
    expect(page.locator('#gx16-closed')).to_have_text('1')
    expect(page.locator('#robot-performance')).not_to_be_visible()
    page.get_by_role('button',name='Positions & history',exact=True).tap()
    expect(page.locator('#journal-list')).to_contain_text('EURUSD')
    page.locator('#gx-trades-sheet [data-gx-close]').tap()

    page.get_by_role('button',name='Refresh data',exact=True).tap()
    expect(page.locator('#gx15-refresh-note')).to_have_text('Refreshed here.')
    expect(page.get_by_role('heading',name='Practice',exact=True)).to_be_visible()
    assert json.loads(page.evaluate('(key)=>localStorage.getItem(key)',key))==saved

    page.locator('.rail').get_by_role('link',name='Signals',exact=True).tap()
    page.get_by_role('button',name='Search crypto or forex').tap()
    page.locator('#asset-search').fill('SOL')
    hold_higher=True
    started=time.monotonic()
    page.get_by_role('button',name='SOLUSD · Crypto').tap()
    expect(page.get_by_role('heading',name='Market analysis',exact=True)).to_be_visible()
    expect(page.locator('#market-picker-open')).to_contain_text('SOL')
    expect(page.locator('#gx11-market-focus')).to_be_visible()
    expect(page.locator('#gx11-market-reason')).not_to_be_empty()
    expect(page.locator('#gx11-market-focus')).not_to_contain_text('ETHUSD')
    expect(page.locator('#gx11-market-focus')).not_to_contain_text('Confirmed BUY')
    expect(page.locator('#market-price')).not_to_have_text('—', timeout=18000)
    expect(page.locator('#market-chart svg').first).to_be_visible(timeout=18000)
    chart_ms=round((time.monotonic()-started)*1000)
    for _ in range(12):
        if pending_higher: break
        page.wait_for_timeout(250)
    assert pending_higher, "Expected 15m confirmation data to remain pending while the 5m chart rendered: " + str(requests)
    expect(page.locator('#paper-open')).to_be_disabled()
    expect(page.locator('#market-chart svg > path')).to_have_count(2)
    expect(page.locator('#market-chart path.gx-candle-up')).to_have_css('fill','rgb(16, 28, 33)')
    expect(page.locator('#market-chart path.gx-candle-up')).to_have_css('stroke','rgb(105, 224, 189)')
    hold_higher=False
    for delayed,headers,response in pending_higher:
        delayed.fulfill(headers=headers,json=response)
    print(f"5m chart visible after {chart_ms}ms in mocked mobile Chromium with confirmation still held")
    expect(page.locator('#market-refresh')).to_be_enabled(timeout=20000)
    page.locator('#market-chart').focus()
    page.keyboard.press('=')
    page.wait_for_timeout(100)
    range_before=page.locator('#gx-chart-range').text_content()
    assert 'visible' in range_before
    with page.expect_request(lambda r:'pair=SOLUSD' in r.url and '/OHLC' in r.url and 'interval=5' in r.url,timeout=16000):
        page.get_by_role('button',name='Refresh data',exact=True).tap()
    expect(page.locator('#gx15-refresh-note')).to_have_text('Refreshed here.',timeout=22000)
    expect(page.locator('#instrument-title')).to_contain_text('SOLUSD')
    expect(page.locator('#gx-chart-range')).to_have_text(range_before)
    assert page.evaluate("window.__refreshDidNotReload")== 'still-here'
    assert json.loads(page.evaluate('(key)=>localStorage.getItem(key)',key))==saved

    expect(page.locator('#trade-flat-actions')).not_to_be_visible()
    page.locator('#gx11-market-checks summary').tap()
    expect(page.locator('#gx11-market-checks-list')).to_be_visible()
    page.get_by_role('button',name='Paper practice tools',exact=True).tap()
    expect(page.locator('#trade-flat-actions')).to_be_visible()
    page.get_by_role('link',name='All signals',exact=False).tap()
    expect(page.locator('#gx9-feed')).to_contain_text('ETHUSD')
    page.get_by_role('button',name='Search crypto or forex').tap()
    page.locator('#asset-search').fill('ETH')
    page.get_by_role('button',name='ETHUSD · Crypto').tap()
    expect(page.locator('#gx11-market-status')).to_have_text('Confirmed BUY')
    expect(page.locator('#gx11-market-source')).to_have_text('Shared robot · paper')
    expect(page.locator('#gx11-market-reason')).to_contain_text('closed above the prior high')
    expect(page.locator('#trade-flat-actions')).not_to_be_visible()

    with page.expect_request(lambda r: 'pair=SOLUSD' in r.url, timeout=8000) if not any('pair=SOLUSD' in u for u in requests) else __import__('contextlib').nullcontext():
        pass
    page.locator('.rail').get_by_role('link',name='Signals',exact=True).tap()
    expect(page.locator('#gx9-feed')).to_contain_text('ETHUSD')
    expect(page.locator('html')).to_have_attribute('data-gx-appearance','night')
    page.locator('#settings-open').tap()
    expect(page.get_by_role('heading',name='Settings',exact=True)).to_be_visible()
    page.get_by_role('switch',name='Day mode').tap()
    expect(page.locator('html')).to_have_attribute('data-gx-appearance','day')
    expect(page.locator('#notification-settings')).to_have_css('background-color','rgb(250, 245, 234)')
    page.locator('#notification-settings button[aria-label="Close settings"]').tap()
    expect(page.locator('#gx9-feed button').first).to_have_css('background-color','rgb(250, 245, 234)')
    expect(page.locator('#gx10-spotlight .gx-candle-body.gx-candle-up').first).to_have_css('fill','rgb(248, 245, 236)')
    expect(page.locator('#gx10-spotlight .gx-candle-body.gx-candle-up').first).to_have_css('stroke','rgb(0, 117, 97)')
    expect(page.locator('#gx10-spotlight .gx-candle-body.gx-candle-down').first).to_have_css('fill','rgb(179, 68, 57)')
    page.get_by_role('button',name='Open market chart',exact=True).tap()
    expect(page.locator('#market-chart path.gx-candle-up')).to_be_visible(timeout=18000)
    expect(page.locator('#market-chart path.gx-candle-up')).to_have_css('fill','rgb(248, 245, 236)')
    expect(page.locator('#market-chart path.gx-candle-up')).to_have_css('stroke','rgb(0, 117, 97)')
    page.locator('.rail').get_by_role('link',name='Signals',exact=True).tap()
    page.reload()
    expect(page.locator('html')).to_have_attribute('data-gx-appearance','day')
    page.locator('#settings-open').tap()
    page.get_by_role('switch',name='Day mode').tap()
    expect(page.locator('html')).to_have_attribute('data-gx-appearance','night')
    page.locator('#notification-settings button[aria-label="Close settings"]').tap()
    state['signals']=[]
    page.goto(addr+'/index.html')
    expect(page.locator('#gx9-feed')).to_contain_text('No confirmed signals yet.')
    expect(page.locator('#gx10-spotlight')).to_contain_text('SOLUSD')
    expect(page.locator('#gx10-spotlight')).to_contain_text('123.45')
    expect(page.locator('#gx10-spotlight svg')).to_be_visible()
    state['scan']='feed_error'
    page.goto(addr+'/index.html')
    expect(page.locator('#gx9-scan')).to_contain_text('couldn’t be verified')
    expect(page.locator('#gx9-feed')).to_contain_text('No current signal could be verified.')
    page.goto(addr+'/index.html?signal='+watch['id'])
    expect(page.locator('#gx9-detail-title')).to_have_text('ADAUSD · SELL')
    expect(page.locator('#gx9-detail-body')).to_contain_text('not a valid entry')
    assert not errors,errors
    page.clock.install()
    page.goto(addr+'/central.html')
    expect(page.locator('#scanner-activity')).to_have_text('Watching 2 · 1 currently confirmed')
    api_before=len([x for x in requests if x=='dashboard-data'])
    with page.expect_request(lambda r: r.url==addr+'/api/robot'):
        page.clock.run_for(61000)
    expect(page.locator('#scanner-activity')).to_have_text('Watching 2 · 1 currently confirmed')
    assert len([x for x in requests if x=='dashboard-data'])>api_before
    print('Mobile Chromium PASS: feed, details/checks/chart, history, practice, search request, scanner states, and watch deep link')
    browser.close()
server.shutdown()
