import test from 'node:test'
import assert from 'node:assert/strict'
import {periodBounds,sumRecorded} from '../lib/cash-week'
import {entries} from '../lib/weekly-data'
test('La settimana a cavallo di Capodanno termina a gennaio',()=>{
 assert.deepEqual(periodBounds('2026-12-28'),{a:'2026-12-28',b:'2027-01-03'})
 assert.equal(periodBounds('2026-12-28:2027-01-02')?.b,'2027-01-02')
 assert.equal(periodBounds('2027-02-29'),null)
 assert.equal(periodBounds('2026-12-28:2026-12-01'),null)
})
test('Importi assenti, zero e centesimi sono distinti',()=>{
 assert.equal(sumRecorded([]),null)
 assert.equal(sumRecorded([0]),0)
 assert.equal(sumRecorded([0.1,0.2,1.05]),1.35)
})
test('Una chiusura per sede e giorno, tutti i prelievi',async()=>{
 const v={date:new Date('2026-12-14'),location_id:'A',signature_name:'Test',user:{photo_url:null}}
 const mock={cashClosing:{findMany:async()=>[{...v,withdrawn:50},{...v,withdrawn:20},{...v,location_id:'B',withdrawn:30}]},cashVaultWithdrawal:{findMany:async()=>[{...v,amount:6},{...v,amount:7}]}}
 const {closings,vault}=await entries(mock as any,null)
 assert.equal(sumRecorded(closings.map(c=>c.amount)),80)
 assert.equal(sumRecorded(vault.map(c=>c.amount)),13)
})
