import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        pg = await b.new_page()
        await pg.goto('http://0.0.0.0:8811/index.html'); await pg.wait_for_timeout(4000)
        r = await pg.evaluate("""(()=>{const out={};const g=c=>{const x=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return {w:c.width,h:c.height,px:Array.from(x)}};
          for(const k of ['cat','dog'])for(let i=0;i<4;i++){const s=cpSprites(k,i);out[k+i]={name:CP_COAT[k][i][0],sit:g(s.sit),w0:g(s.walk[0]),w1:g(s.walk[1])}}
          out.stg=CP_STG;return out})()""")
        json.dump(r, open('/tmp/sprites.json','w'))
        print({k:(v['sit']['w'],v['sit']['h'],v['w0']['w'],v['w0']['h'],v['name']) for k,v in r.items() if k!='stg'}, r['stg'])
        await b.close()
asyncio.run(main())
