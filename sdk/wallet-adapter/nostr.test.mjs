import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveNostrAlias } from './nostr.js'

const alias='alice@example.org', pubkey='a'.repeat(64)
const now=Math.floor(Date.now()/1000)
const profile={alias, identity_pubkey:'02'+pubkey, methods:[{type:'Onchain'}], updated_at:now-5, expires_at:now+300, revoked:false}
const event=(update={})=>({id:'b'.repeat(64),kind:30078,tags:[['d','satspath-profile:'+alias]],created_at:now,pubkey,sig:'d'.repeat(128),content:JSON.stringify({profile:{...profile,...update},signature:'c'.repeat(128)})})
const input={alias,identityPin:pubkey, readEvents:async()=>[event()],verifyEvent:()=>true,verifySignedProfile:()=>true}
test('pinned and NIP-05 discovery never authorize spending',async()=>{
  for(const opts of [input,{...input,identityPin:undefined,fetchImpl:async(url,init)=>{
    assert.equal(url,'https://example.org/.well-known/nostr.json?name=alice')
    assert.equal(init.redirect,'error')
    assert.equal(init.credentials,'omit')
    return Response.json({names:{alice:pubkey}})
  }}])assert.equal((await resolveNostrAlias(opts)).paymentAuthorized,false)
})
test('bad signature, wrong alias, expiry, wrong author and a later revocation fail closed',async()=>{
  for(const change of [{verifyEvent:()=>false},{verifySignedProfile:()=>false},{identityPin:'1'.repeat(64)},
    ...[{alias:'bob@example.org'},{identity_pubkey:'03'+'c'.repeat(64)},{expires_at:now},{revoked:true}].map(update=>({
      readEvents:async()=>[event(),{...event(update),id:'1'.repeat(64),created_at:now+1}]
    }))])await assert.rejects(resolveNostrAlias({...input,...change}))
})
test('rejects events expiring during profile verification',async(t)=>{
  const e=event()
  e.tags.push(['expiration',String(now+10)])
  t.mock.method(Date,'now',()=>now*1000)
  let checked=false
  await assert.rejects(resolveNostrAlias({...input,readEvents:async()=>[e],verifySignedProfile:async()=>{
    checked=true
    Date.now.mock.mockImplementation(()=>(now+10)*1000)
    return true
  }}))
  assert.equal(checked,true)
})
test('rejected NIP-05 responses release the stream',async()=>{
  for(const [status,type] of [[200,'text/plain'],[403,'application/json']]){
    let cancelled=false
    const body=new ReadableStream({cancel(){cancelled=true}})
    const fetchImpl=async()=>new Response(body,{status,headers:{'content-type':type}})
    await assert.rejects(resolveNostrAlias({...input,identityPin:undefined,fetchImpl}))
    assert.equal(cancelled,true)
  }
})

test('a pending stream cancellation cannot block NIP-05 rejection', { timeout: 2000 }, async () => {
  let cancelled = false
  const body = new ReadableStream({
    cancel() {
      cancelled = true
      return new Promise(() => {})
    }
  })
  const fetchImpl = async () => new Response(body, { status: 403 })
  await assert.rejects(resolveNostrAlias({ ...input, identityPin: undefined, fetchImpl }))
  assert.equal(cancelled, true)
})
