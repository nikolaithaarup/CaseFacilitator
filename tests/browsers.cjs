// Exercise the actual exported Expo routes. Review URLs are opt-in and must be
// protected preview deployments, never a production alias.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium,webkit}=require('playwright')
const serve=(...params)=>require('../.expo/gw/browser-server.cjs').serve(...params)
const target=process.env.CF_REVIEW_URL
const directory=process.env.CF_EVIDENCE||'.expo/evidence'
fs.mkdirSync(directory,{recursive:true})
const sizes={phone:[390,844],tablet:[1180,820],desktop:[1440,930]}
const click=(page,id)=>page.getByTestId(id).click()
const button=(page,name)=>page.getByRole('button',{name,exact:true})
async function enabled(locator){
  await locator.waitFor({state:'visible'})
  await locator.click({trial:true})
}
async function run(name,browserType,connected){
  const host=target?null:await serve(connected)
  const url=target?new URL(target).origin:host.url
  if(target)assert.match(url,/^https:\/\/synapse-facilitator-[a-z0-9]+-nikolaithaarups-projects\.vercel\.app$/)
  const browser=await browserType.launch()
  const pages=[],errors=[]
  async function client(path){
    const context=await browser.newContext({serviceWorkers:"block",locale:'da-DK',viewport:{width:1180,height:820}})
    await context.route('**/*',route=>{
      const destination=new URL(route.request().url())
      if(destination.origin!==url)return route.abort()
      if(!['GET','HEAD'].includes(route.request().method())&&destination.pathname!=='/api/simulation')return route.abort()
      return route.continue()
    })
    await context.routeWebSocket('**/*',socket=>socket.close())
    const page=await context.newPage()
    pages.push(page)
    page.setDefaultTimeout(target?60000:30000)
    page.on('pageerror',err=>errors.push(err.message))
    if(target)await context.addCookies([{name:'_vercel_jwt',value:process.env.CF_REVIEW_COOKIE,url,httpOnly:true,secure:true}])
    await page.goto(path)
    return page
  }
  async function shot(page,phase){
    for(const [size,[width,height]] of Object.entries(sizes)){
      await page.setViewportSize({width,height})
      await page.waitForTimeout(140)
      await page.evaluate(()=>document.querySelectorAll('.cf-app,.cfm,.cf-main').forEach(x=>x.scrollTo(0,0)))
      const overflow=await page.evaluate(()=>Array.from(document.querySelectorAll('html,.cf-app,.cfm')).filter(x=>x.scrollWidth>x.clientWidth+3).map(x=>x.className))
      assert.deepEqual(overflow,[],phase+' / '+size+' overflow '+overflow.join())
      await page.screenshot({path:directory+'/'+name+'-'+phase+'-'+size+'.png'})
    }
    await page.setViewportSize({width:1180,height:820})
  }
  try{
    const lead=await client(url+'/')
    await lead.getByTestId('case-search').waitFor()
    if(target)await lead.getByText(/Testmiljø|Beskyttet øvelse/).first().waitFor()
    await shot(lead,'01-library')
    await click(lead,'case-MED_v3_001_STEMI_INFERIOR_MED_HYPOTENSION')
    await lead.getByText('Tilpas patient og forløb',{exact:false}).first().click()
    await lead.getByTestId('rhythm').selectOption('SINUS')
    await click(lead,'case-create')
    await lead.getByTestId('ready').waitFor()
    await shot(lead,'02-preparation')
    await click(lead,'ready')
    await lead.getByTestId('start').waitFor()
    async function join(role){
      await click(lead,'invite-'+role)
      const input=lead.getByTestId('invite-url')
      await input.waitFor()
      const link=await input.inputValue()
      assert.equal(new URL(link).origin,url)
      const member=await client(link)
      await input.waitFor({state:'hidden'})
      return member
    }
    const monitor=await join('MONITOR_DEVICE')
    const learner=await join('LEARNER_UNIT')
    if(!target){
      let once=true
      await lead.route('**/api/simulation',async route=>{
        if(once&&route.request().postDataJSON().command?.type==='start'){
          once=false
          const response=await route.fetch()
          assert.equal(response.status(),200)
          return route.abort('failed')
        }
        await route.continue()
      })
    }
    await click(lead,'start')
    if(!target)await button(lead,'Prøv igen').click()
    await lead.getByTestId('pause').waitFor()
    const learnerAction=learner.waitForResponse(r=>new URL(r.url()).pathname==='/api/simulation'&&r.request().method()==='POST'&&!!r.request().postDataJSON().command)
    await click(learner,'action-A_JAW_CHIN_LIFT')
    const learnerAcknowledgement=await (await learnerAction).json()
    assert.equal(learnerAcknowledgement.ack.status,'ACCEPTED')
    await learner.locator('.cf-recent').getByText(/Kæbeløft/).waitFor()
    await lead.locator('.cf-last').getByText(/Kæbeløft/).waitFor()
    await shot(lead,'03-run')
    assert.doesNotMatch(await learner.locator('body').innerText(),/STEMI|S_GOOD|S_BAD|SINUS|Vasodilatation/i)
    // The learner just changed the shared revision. A rendered monitor may
    // still be one poll behind even though the lead received the action.
    // Wait for the monitor's own next request to prove it applied that
    // revision, rather than automatically retrying a rejected power command.
    await monitor.waitForRequest(r=>new URL(r.url()).pathname==='/api/simulation'&&r.method()==='POST'&&
      (r.postDataJSON().knownRevision??-1)>=learnerAcknowledgement.ack.revision)
    await button(monitor,'Tænd').click()
    await enabled(button(monitor,'SpO₂'))
    if(connected)host.ppj.loseNextResponse=true
    for(const label of ['SpO₂','EtCO₂','NIBP']){
      await button(monitor,label).click()
      await monitor.getByText(label+' · Gemt',{exact:true}).waitFor()
    }
    await shot(monitor,'04-monitor')
    await monitor.getByLabel('Energi i joule').selectOption('120')
    await button(monitor,'Oplad').click()
    await button(monitor,'Aflad').click()
    await monitor.getByText(/Afladet · 120 J/).waitFor()
    await monitor.waitForTimeout(3400)
    assert.equal(await button(monitor,'Simulér stød').isDisabled(),true)
    await button(monitor,'Oplad').click()
    await button(monitor,'Simulér stød').click()
    await monitor.getByText(/Simuleret stød · 120 J/).waitFor()
    assert.equal(await button(monitor,'Simulér stød').isDisabled(),true)
    await button(monitor,'12-afl. EKG').click()
    await button(monitor,'Vis EKG').click()
    const trace=monitor.locator('dialog img')
    await trace.waitFor()
    const original=await trace.getAttribute('src')
    assert.ok(original.length>500)
    await button(monitor,'Luk').click()
    await lead.locator('.cf-last').getByText(/12-afl. EKG · Gemt/).waitFor()
    await click(lead,'progress')
    await lead.getByTestId('rhythm').selectOption('AF')
    await click(lead,'adjust')
    await lead.getByText('EKG · AF',{exact:true}).waitFor()
    await monitor.reload()
    await button(monitor,'Vis EKG').click()
    assert.equal(await trace.getAttribute('src'),original)
    await shot(monitor,'05-ecg')
    await button(monitor,'Luk').click()
    await monitor.context().setOffline(true)
    await monitor.getByText('Offline',{exact:true}).waitFor()
    await monitor.context().setOffline(false)
    await enabled(button(monitor,'SpO₂'))
    await lead.reload()
    await click(lead,'pause')
    await monitor.getByText('Pause',{exact:true}).first().waitFor()
    await click(lead,'resume')
    await enabled(button(monitor,'SpO₂'))
    await click(lead,'finish')
    await click(lead,'confirm')
    await lead.getByTestId('archive').waitFor()
    await monitor.getByText('Afsluttet',{exact:true}).first().waitFor()
    assert.equal(await button(monitor,'Tænd').isDisabled(),true)
    await shot(lead,'06-debrief')
    await button(lead,'Vis optaget EKG').click()
    assert.equal(await lead.locator('dialog img').getAttribute('src'),original)
    await button(lead,'Luk').click()
    if(connected){
      const received=host.ppj.received()
      assert.equal(received.filter(e=>e.observationType==='SHOCK').length,1)
      assert.equal(received.filter(e=>e.observationType==='SPO2').length,1)
      assert.equal(received.filter(e=>e.observationType==='ECG_12_LEAD_ACQUIRED').length,1)
      assert.equal(received.length,new Set(received.map(e=>e.eventId)).size)
      console.log('PPJ synthetic receiver',received.map(e=>e.observationType))
    }else if(host)assert.deepEqual(host.ppj.received(),[])
    await click(lead,'archive')
    await click(lead,'confirm')
    await lead.getByText('Arkiveret',{exact:true}).first().waitFor()
    await click(lead,'home')
    await click(lead,'history')
    await lead.locator('[data-testid^="session-"]').first().click()
    await lead.getByText('Arkiveret',{exact:true}).first().waitFor()
    assert.deepEqual(errors,[])
    console.log('PASS',name,connected?'synthetic PPJ':'standalone',Object.keys(sizes))
  }catch(e){
    for(const [index,p] of pages.entries()){
      console.error(name,index,(await p.locator('body').innerText({timeout:2000}).catch(()=>'' )).slice(0,950))
      await p.screenshot({path:directory+'/failed-'+name+'-'+index+'.png',timeout:3000}).catch(()=>{})
    }
    console.error('Page errors',errors)
    throw e
  }finally{await browser.close();if(host)await host.stop()}
}
async function main(){
  if(process.env.CF_ENGINE!=='webkit')await run('chromium',chromium,!target)
  if(process.env.CF_ENGINE!=='chromium')await run('webkit',webkit,false)
}
main().catch(e=>{console.error(String(e).replace(/https?:\/\/\S+/g,'[url]'));process.exitCode=1})
