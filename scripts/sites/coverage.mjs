import {readFileSync} from 'node:fs'
const sites=JSON.parse(readFileSync('src/sites/sites.json'))
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
for(const benchmark of ["benchmark","benchmark2"]){
let total=0,hits=0
for(const line of readFileSync('scripts/sites/'+benchmark,'utf8').trim().split('\n')){
 const [country,...names]=line.split('|')
 const missing=names.filter(n=>!sites.some(s=>country===s.country&&[s.name,...s.aliases].some(a=>norm(a).includes(norm(n)))))
 total+=names.length
 hits+=names.length-missing.length
 if(missing.length)console.log(country,missing.join(', '))
}
console.log(hits,total)
}
