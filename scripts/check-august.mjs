// Optional historical replay. Only data from the pinned commit is consumed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createPublicKey } from 'node:crypto'
import { build } from 'esbuild'

const archive = process.argv[2]
if (!archive) throw new Error('Usage: node scripts/check-august.mjs <path to dsh-akn-plugin clone>')
const commit = '2b9cd6609463c6a009cb022813620d04bcbf125f'
const git = (...args) => execFileSync('git', ['-C', archive, ...args], { encoding: 'utf8' })
const read = path => git('cat-file', 'blob', commit + ':conformance/' + path)
const json = path => JSON.parse(read(path))
const names = group => git('ls-tree', '--name-only', commit + ':conformance/' + group)
  .split(/\r?\n/).filter(name => name.endsWith('.json')).map(name => group + '/' + name)

await build({
  entryPoints: ['packages/protocol/src/index.ts'], bundle: true, platform: 'node',
  format: 'esm', packages: 'external', outfile: '.work/august-check.mjs',
})
const { validateProtocolObject, verifyAttestation } = await import('../.work/august-check.mjs')
const valid = names('valid')
const invalid = names('invalid')
const golden = json('golden-digests/aexp-0.1.json')
const key = createPublicKey(read('keys/fixture-ed25519-public.pem'))
const options = {
  expectedSubject: json('keys/fixture-subject.json'),
  resolveKey: id => id === 'https://aen.dev/conformance/keys/fixture-ed25519' ? key : undefined,
}
assert.deepEqual([valid.length, invalid.length, Object.keys(golden).length], [19,23,19])
const checked = new Set()
for (const path of valid) {
  const obj = json(path)
  assert.equal(validateProtocolObject(obj).ok, true, path)
  assert.equal(obj.digest, golden[obj.objectType], path)
  checked.add(obj.objectType)
}
assert.equal(checked.size, 19)
assert.equal(verifyAttestation(json('valid/attestation.json'), options).ok, true)
const tampered = 'invalid/attestation-signature-tampered.json'
assert.ok(invalid.includes(tampered))
for (const path of invalid) {
  const obj = json(path)
  const result = path === tampered ? verifyAttestation(obj, options) : validateProtocolObject(obj)
  assert.equal(result.ok, false, path)
}
console.log({commit, accepted:valid.length, rejected:invalid.length, goldenDigests:checked.size})
