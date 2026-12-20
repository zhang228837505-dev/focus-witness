import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {realpathSync,mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync} from 'node:fs'
import {join, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {cases, replay} from './replay.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const sandbox = mkdtempSync(join(realpathSync(tmpdir()),'focus-witness-'))
const snapshot = join(root,'evidence')
const out = join(root,'rebuilt')
const query = 'row recycling'
const env = {HOME:sandbox, USERPROFILE:sandbox, PATH:process.env.PATH, LANG:'en_US.UTF-8'}
const opts = {env,cwd:sandbox,encoding:'utf8',timeout:15000}
const exe = lib => join(root,'node_modules','@knolo',lib,'bin',lib==='cli'?'knolo.mjs':'knolo-'+lib+'.mjs')
const cli = (lib,...args) => execFileSync(process.execPath,[exe(lib), ...args],opts)
const read = path => JSON.parse(readFileSync(path,'utf8'))
const save = (path,x) => writeFileSync(path,JSON.stringify(x,null,2)+'\n')

function notes(rows) {
  const docs = {}
  for (const [name,[want,,scenario]] of Object.entries(cases)) {
    const sample = rows.filter(row => row.change === name)
    assert.equal(sample.length,6)
    docs[name] = [
      '# Dispatch desk / '+name, scenario,
      'Fixture contract: open elm. When it is still actionable, return to that order. Otherwise return to All orders. Expected target: '+want+'.',
      'Node holds the original element. First picks the first row. Key resolves the order again, falling back when missing or disabled.',
      'Each run starts fresh. Enter opens the dialog. Escape cancels or Enter selects Close. After two frames, record focus and press Enter once.',
      ...sample.map(r => [r.mode,r.close,'focus='+r.focus,'next='+r.enter,r.pass?'PASS':'FAIL'].join(' | ')),
      'A result applies to the synthetic orders.html fixture only. Reproduce with npm test. Do not infer that another page passes from this receipt.'
    ].join('\n')+'\n'
  }
  return docs
}

async function lookup(config) {
  const child = spawn(process.execPath,[exe('mcp'),'--config',config],{...opts,stdio:['pipe','pipe','inherit']})
  const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]()
  let seq = 0
  async function rpc(method,params,notify=false) {
    const id=++seq
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:notify?undefined:id,method,params})+'\n')
    if (notify) return
    for (;;) {
      const msg = await lines.next()
      assert(!msg.done,'MCP closed before response')
      const obj = JSON.parse(msg.value)
      if (obj.id!==id) continue
      if (obj.error) throw Error(obj.error.message)
      if (obj.result.isError) throw Error(obj.result.content[0].text)
      return obj.result
    }
  }
  try {
    await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'focus-witness',version:'1.0.0'}})
    await rpc('notifications/initialized',{},true)
    async function search(text) {
      const r = await rpc('tools/call',{name:'knolo_search',arguments:{imageIds:['skills'],query:text,limit:10}})
      return r.structuredContent ?? JSON.parse(r.content[0].text)
    }
    const all = await search('dispatch desk')
    const docs = notes(read(join(root,'observations.json')))
    assert.equal(all.hits.length,Object.keys(docs).length)
    for (const [key,text] of Object.entries(docs)) {
      const hit = all.hits.find(h => h.excerpt.includes('notes/'+key+'/SKILL.md'))
      assert(hit && hit.excerpt.trimEnd().endsWith(text.trimEnd()), 'Missing or stale trace for '+key)
    }
    const missing = await search('quartzite')
    assert.equal(missing.hits.length,0,'Unknown term must not produce evidence')
    const found = await search(query)
    assert.equal(found.hits.length,1)
    assert.equal(found.hits[0].match,'all')
    assert(found.hits[0].excerpt.trimEnd().endsWith(docs.recycle.trimEnd()))
    return found
  } finally {
    child.stdin.end()
    child.kill()
  }
}

async function build() {
  const rows = await replay()
  assert.deepEqual(rows,read(join(root,'observations.json')))
  const skills=join(sandbox,'notes'),empty=join(sandbox,'empty')
  mkdirSync(empty)
  for (const [key,text] of Object.entries(notes(rows))) {
    const folder=join(skills,key)
    mkdirSync(folder,{recursive:true})
    writeFileSync(join(folder,'SKILL.md'),text)
  }
  const box=join(sandbox,'box.json')
  cli('box','init','--config',box,'--skills',skills,'--managed-skills',empty,'--agent','publisher')
  const cfg=read(box)
  assert.deepEqual(cfg.scopes.skills.roots,[skills,empty])
  for (const k of ['files','memory','transcripts']) assert.deepEqual(cfg.scopes[k].roots,[])
  cli('box','build','--config',box)
  const config=join(cfg.output,'knolo-mcp.json')
  const {mounts} = read(config)
  assert.equal(mounts.length,1)
  const {path,sha256,stateRoot} = mounts[0]
  const result=await lookup(config)
  const [hit]=result.hits
  assert.equal(hit.stateRoot,stateRoot)
  const bundle = join(sandbox,'row.receipt.json')
  cli('cli','receipt','export',hit.receiptId,'--config',config,'--out',bundle)
  const proof = verify(path,bundle,{sha256,stateRoot})
  assert.deepEqual({sha256,stateRoot},read(join(snapshot,'pin.json')),'Rebuild changed the image')
  mkdirSync(out,{recursive:true})
  copyFileSync(path,join(out,'focus.v5'))
  copyFileSync(bundle,join(out,'row.receipt.json'))
  save(join(out,'pin.json'),{sha256,stateRoot})
  writeFileSync(join(out,'verify.txt'),proof.verify)
  writeFileSync(join(out,'cite.txt'),proof.cite)
  console.log(JSON.stringify({sha256,stateRoot}))
}
function verify(path,bundle,pin) {
  const run = command => cli('cli','receipt',command,bundle,'--pack',path)
  const verify=run('verify'), cite=run('cite')
  const v=JSON.parse(verify), c=JSON.parse(cite)
  assert.equal(v.ok,true)
  assert.equal(v.integrity,'record-and-replay')
  assert.equal(v.decision,'allow')
  assert.equal(v.byteSha256,pin.sha256)
  assert.equal(v.stateRoot,pin.stateRoot)
  assert.deepEqual(c.pack,{byteSha256:pin.sha256,stateRoot:pin.stateRoot})
  return {verify,cite}
}

async function check() {
  const pin = read(join(snapshot,'pin.json'))
  const path=join(snapshot,'focus.v5'), bundle=join(snapshot,'row.receipt.json')
  const {policy,receipt} = read(bundle)
  const proof=verify(path,bundle,pin)
  for (const [key,output] of Object.entries(proof)) {
    assert.deepEqual(JSON.parse(output),read(join(snapshot,key+'.txt')))
  }
  const config=join(sandbox,'reader.json'), policyPath=join(sandbox,'policy.json')
  save(policyPath,policy)
  save(config,{agentId:'reader',auditDir:join(sandbox,'audit'),
    mounts:[{id:'skills',path,...pin,policyPath,agents:['reader'],principal:'box:reader'}]})
  const {hits:[hit]}=await lookup(config)
  assert.equal(receipt.query,query)
  assert.equal(receipt.hitCount,1)
  assert.deepEqual(receipt.returned,[{objectId:hit.objectId,start:hit.start,end:hit.end}])
  console.log('Verified saved bundle and citation. All five notes match the traces.')
  console.log('No evidence for quartzite. One exact hit for '+query+'.')
  console.log(hit.excerpt)
}
try {
  const command = process.argv[2]
  if (command === 'build') await build()
  else if (command === 'check') await check()
  else throw Error('Expected check or build')
} finally { rmSync(sandbox,{recursive:true,force:true}) }
