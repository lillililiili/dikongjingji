// Compact local vector illustrations. Emblems are placeholders, not official logos.
const encode=(body:string,box='0 0 64 64')=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+box+'">'+body+'</svg>')

export const skyline=encode(
  '<defs><linearGradient id="sky" x2=".3" y2="1"><stop stop-color="#e8f5ff"/><stop offset="1" stop-color="#aed5fa"/></linearGradient>'+
  '<linearGradient id="fade"><stop stop-color="#eaf4ff"/><stop offset=".63" stop-color="#e3f3ff" stop-opacity="0"/></linearGradient>'+
  '<linearGradient id="tower" x2="1" y2=".35"><stop stop-color="#edf8ff"/><stop offset=".45" stop-color="#a4cff8"/><stop offset=".48" stop-color="#70adf0"/><stop offset="1" stop-color="#4284d1"/></linearGradient>'+
  '<linearGradient id="water" x2="0" y2="1"><stop stop-color="#8bc3f5"/><stop offset=".9" stop-color="#e9f6ff"/></linearGradient></defs>'+
  '<rect width="400" height="125" fill="url(#sky)"/>'+
  '<circle cx="339" cy="49" r="29" fill="#fff3d9"/><circle cx="339" cy="49" r="36" fill="none" stroke="#fff" opacity=".56"/>'+
  '<path d="M166 85Q204 77 222 67T267 57T321 62T402 40V93H166Z" fill="#b6d9f7"/>'+
  '<g fill="#88b9eb"><path d="M175 86V68h17v9h12V62h11v17h15V58h11v16h14V53h7v16h22V58h23v14h17V56h9v13h29V44h14v22h15V53h13v38Z"/></g>'+
  '<path d="M216 89V56l14-5v38m11 0V43l12 6v40m16 0V31l22-11v69m5 0V47l15-8 3 50m24 0V43l12 3 2 43m8 0V57l18-8v39m8 0V22l20 5v61" fill="url(#tower)"/>'+
  '<path d="M270 31l11 4 10-15m-10 15v46m16-34 8 4v29m34-35 6 4v25" stroke="#f2fbff" stroke-width="1" fill="none"/>'+
  '<path d="M203 88Q248 84 264 67q-2 14-20 21m6 0q17-5 19-21 2 10 23 21m-12 0q23-11 30-22 7 12 22 22" fill="white"/>'+
  '<path d="M0 87H400V125H0Z" fill="url(#water)"/>'+
  '<g stroke="#fff" fill="none"><path d="M171 88H400M250 91h90m-40 4h85m-164 0h62m74-8V57l5 30m-42-1q33-11 37-27 9 19 47 23" stroke-width="1.7"/>'+
  '<path d="M320 86l37-26-24 26 24-22-13 22 13-19 14 19-13-22 24 21-23-24 36 22" opacity=".82"/>'+
  '<path d="M63 107C192 76 219 28 330 10" stroke-width="2.2" opacity=".84"/><path d="M142 86Q209 28 399 2" opacity=".92"/></g>'+
  '<path d="M0 0H400V125H0Z" fill="url(#fade)"/>'+
  '<g transform="translate(220 29) rotate(-13)" fill="#225c9b"><path d="M-9-3h18l-2 6H-7zM-17-6h3v4h-3zm31 0h3v4h-3zM-3 4h6v3h-6z"/>'+
  '<path d="M-16-3L0 1l16-4M-9 1l-3 6m21-6 3 6" stroke="#225c9b" stroke-width="1.8" fill="none"/>'+
  '<ellipse cx="-15" cy="-7" rx="9" ry=".9"/><ellipse cx="15" cy="-7" rx="9" ry=".9"/><circle cx="0" cy="5.2" r="1.2" fill="#ffb152"/></g>',
  '0 0 400 125')

const colors=[['#0b579d','#29badd'],['#126c68','#49caa1'],['#2459b6','#72a7ed'],['#a14828','#f3944a'],['#4358ab','#728ed8'],['#047b98','#4cbcb5']]
const wings=[
  ['M5 24l23 8 18-19-14 35zM9 36l15 6 4 9z','M31 51l24-39 5 17-20 19z'],
  ['M6 41q12-2 26-28 16 21 26 20L33 22 20 43z','M5 48q10-7 24-6 8 2 28-6-5 12-25 12z'],
  ['M8 32 57 11 36 54 30 36 50 17 25 32z','M6 39l17-3 3 10zM13 50l14-3-2 7z'],
  ['M5 18l25 11 4 13L11 29zM11 35l24 10-2 7z','M31 25l28-13-20 30zM42 43l14-8-10 11z'],
  ['M6 41L28 9l6 15-14 19zM23 54l14-26 4 12-6 11z','M32 10l26 33-12 3z'],
  ['M4 26l23-1 10-12 15 1-22 29zM12 35l10 1 4 8z','M30 48l25-32 5 12-17 18z']
]
export function emblem(name:string){
  const key=Array.from(name).reduce((sum,letter,i)=>sum+letter.charCodeAt(0)*(i+21)**2,0)%97
  const pair=colors[key%colors.length]!
  const wing=wings[key%wings.length]!
  return encode('<circle cx="32" cy="32" r="30" fill="#fff" stroke="'+pair[0]+'" stroke-opacity=".18"/>'+
   '<g transform="translate(6 6) scale(.82)"><path d="'+wing[0]+'" fill="'+pair[0]+'"/><path d="'+wing[1]+'" fill="'+pair[1]+'"/></g>')
}
