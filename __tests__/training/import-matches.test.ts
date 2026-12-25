import { expect, it } from 'vitest'
import { catalogMatches, catalogSearch } from '@/lib/training/import-matches'

const rows = ['Barbell Bench Press','Hammer Curls','Alternating Dumbbell Hammer Curls','Incline Dumbbell Press','Cable Bicep Curl bar','Cable Bicep Curl rope','Flat Cable Fly','Standing Cable Fly','Cable Fly - High to Low','Cable Fly Low to High'].map(name=>({name,equipment:name.includes('Hammer')?'dumbbell':'cable'}))
function find(name:string) {
  return catalogMatches(name,rows.filter(row=>row.name.toLowerCase().includes(catalogSearch(name).toLowerCase())))
}
it('matches the sample workout and presents ambiguous variations for a tap',()=>{
  expect(find('Barbell bench press').match?.name).toBe('Barbell Bench Press')
  expect(find('Dumbbell hammer curl').match?.name).toBe('Hammer Curls')
  expect(find('DB hammer curls').match?.name).toBe('Hammer Curls')
  expect(find('Incline dumbbell presses').match?.name).toBe('Incline Dumbbell Press')
  expect(find('Cable curl').match).toBeUndefined()
  expect(find('Cable curl').options.map(x=>x.name)).toEqual(['Cable Bicep Curl bar','Cable Bicep Curl rope'])
  expect(find('Cable fly').options[0].name).toBe('Standing Cable Fly')
  expect(find('Cable flies').options).toHaveLength(4)
})
it('never silently chooses a rope attachment, alternating curl or fly angle',()=>{
  for(const name of ['Dumbbell hammer curl','Cable curl','Cable fly']){
    expect(catalogMatches(name,rows.filter(x=>/rope|Alternating|Standing/.test(x.name))).match).toBeUndefined()
  }
})
