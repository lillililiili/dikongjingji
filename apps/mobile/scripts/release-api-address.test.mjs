import assert from 'node:assert/strict'
import test from 'node:test'
import { requireBuildApiAddress } from './release-flags.mjs'

const address = (value) => ({ VITE_INSPECTION_API_BASE_URL: value })
const local = { VITE_INSPECTION_ALLOW_INSECURE_LOCAL_API: 'true' }
const lan = { VITE_INSPECTION_ALLOW_INSECURE_LAN_API: 'true' }

test('public builds require an explicit HTTPS service', () => {
  requireBuildApiAddress(address('https://api.example.invalid/gateway'))
  for (const invalid of ['', 'http://localhost:8080', 'https://a.example.invalid/?token=x',
    'https://a.example.invalid/#', 'https://user:password@a.example.invalid', 'https:api.example.invalid']) {
    assert.throws(() => requireBuildApiAddress({ ...address(invalid), ...local, ...lan }), /VITE_INSPECTION_API_BASE_URL/)
  }
})

test('pilot device builds only allow explicit local test network settings', () => {
  requireBuildApiAddress({ ...address('http://localhost:18428'), ...local }, true)
  requireBuildApiAddress({ ...address('http://172.16.1.2:18428'), ...lan }, true)
  for (const invalid of [
    address('http://127.0.0.1:18428'),
    { ...address('http://192.168.1.2'), ...local },
    { ...address('http://10.example.invalid'), ...lan },
    { ...address('http://172.32.1.2'), ...lan },
    { ...address('http://api.example.invalid'), ...local, ...lan },
  ]) assert.throws(() => requireBuildApiAddress(invalid, true), /HTTPS/)
})
