import { normalizeCaseScenario } from '../src/domain/cases/normalize'
import { ALL_CASES } from '../src/domain/cases/generator'
import type { CaseScenario, PatientVitals } from '../src/domain/cases/types'
import { rhythmKeys } from '../src/monitor/rhythms'
import { ranges, type Setup } from '../src/workflow/types'
import medical from '../data/cases_v3_medical.json'
import trauma from '../data/cases_v3_trauma.json'
import hlr from '../data/cases_v3_hlr.json'

// These bundled sources are pinned on the server. No patient truth in the Expo bundle.
function load(data: unknown[], source:string, category?:CaseScenario['category']){
  return data.map(item=>{
    const scenario=normalizeCaseScenario(item)
    const raw=item as CaseScenario
    scenario.category=category ?? (scenario.caseType==='Hovedtraume'?'TRAUMA':'MEDICAL')
    scenario.meta={...scenario.meta,source,difficultyKnown:!!raw.difficulty,fictional:true}
    for(const state of scenario.states){
      // Inconsistent or absent unit in the trauma source. A facilitator can set kPa explicitly.
      if(category==='TRAUMA') delete state.vitals.etco2
    }
    return scenario
  })
}
export const catalogue=[
  ...load(medical,'data/cases_v3_medical.json','MEDICAL'),
  ...load(hlr,'data/cases_v3_hlr.json','HLR'),
  ...load(trauma,'data/cases_v3_trauma.json','TRAUMA'),
  ...load(ALL_CASES,'src/domain/cases/generator.ts')
]

export class Denial extends Error {
  constructor(public status=400, message='Ugyldig handling.'){super(message)}
}
export function check(value:unknown,status?:number,message?:string):asserts value{
  if(!value)throw new Denial(status,message)
}
export function allowedKeys(object:unknown,keys:string[]){
  check(object && typeof object==='object'&&!Array.isArray(object)&&Object.keys(object).every(k=>keys.includes(k)))
}
export function validateAdjustment(vitals?:Partial<PatientVitals>,rhythm?:string|null){
  check(rhythm==null || rhythmKeys.some(key=>key===rhythm))
  if(vitals===undefined)return
  allowedKeys(vitals,Object.keys(ranges))
  for(const [key,value] of Object.entries(vitals)){
    const [min,max]=ranges[key as keyof PatientVitals]
    check(Number.isFinite(value)&&value>=min&&value<=max && (['etco2','temp','bs'].includes(key)?Number.isInteger(value*10):Number.isInteger(value)))
  }
}
export function configure(setup:Setup){
  allowedKeys(setup,['caseId','hlrMode','age','sex','vitals','rhythm','transitionIds'])
  check(['BLS','ALS'].includes(setup.hlrMode))
  check(setup.age===undefined||(Number.isInteger(setup.age)&&setup.age>=0&&setup.age<=120))
  check(setup.sex===undefined||['K','M'].includes(setup.sex))
  validateAdjustment(setup.vitals, setup.rhythm)
  const source=catalogue.find(c=>c.id===setup.caseId)
  check(source)
  const scenario=structuredClone(source)
  if(setup.age!==undefined)scenario.patientInfo.age=setup.age
  if(setup.sex)scenario.patientInfo.sex=setup.sex
  const initial=scenario.states.find(s=>s.id===scenario.initialStateId)!
  Object.assign(initial.vitals,setup.vitals)
  const selected=setup.transitionIds??[]
  check(Array.isArray(selected)&&selected.length<=scenario.transitions.length)
  const permitted=scenario.transitions.filter(t=>source.category!=='HLR'&&!/rosc/i.test(t.toStateId)&&selected.includes(t.id))
  check(selected.every(id=>permitted.some(t=>t.id===id)))
  scenario.transitions=permitted
  scenario.meta={...scenario.meta,hlrLevel:setup.hlrMode}
  return scenario
}
