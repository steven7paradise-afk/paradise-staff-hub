import {test} from 'node:test'
import assert from 'node:assert/strict'
import {daysInPeriod} from '../lib/sickness-period'
test('Registro malattie · suddivide le date inclusive tra mesi e anni',()=>{
  const start='2026-12-30T00:00:00.000Z', end='2027-01-03T00:00:00.000Z'
  assert.equal(daysInPeriod(start,end,2026),2)
  assert.equal(daysInPeriod(start,end,2027,0),3)
  assert.equal(daysInPeriod(start,end,2027,1),0)
  assert.equal(daysInPeriod('2028-02-29','2028-02-29',2028,1),1)
})
import {sicknessDates} from '../lib/sickness-period'
test('Modifica date · rifiuta date impossibili, incomplete o invertite',()=>{
  assert.equal(sicknessDates("2027-02-29","2027-03-01"),null)
  assert.equal(sicknessDates("2027-01-03","2027-01-02"),null)
  assert.equal(sicknessDates(null,"2027-01-02"),null)
  assert.equal(sicknessDates("2028-02-29","2028-02-29")?.end_date.toISOString(),"2028-02-29T00:00:00.000Z")
})
