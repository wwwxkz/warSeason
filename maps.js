// Each undirected border is written once. Map logic is shared by Node and the browser.
function build(name, vector, rows) {
  const territories = {}
  for (const [code, label] of rows) territories[code] = { name: label, neighbors: [] }
  for (const [code, , edges] of rows) {
    for (const neighbor of edges.split(' ').filter(Boolean)) {
      territories[code].neighbors.push(neighbor)
      territories[neighbor].neighbors.push(code)
    }
  }
  return { name, vector, territories }
}

const world = build('Mundo', 'war-world', [
  ['MX', 'México', 'CO CA NY'],
  ['CA', 'Califórnia', 'NY VA OT'],
  ['NY', 'Nova York', 'LB OT'],
  ['LB', 'Labrador', 'GR OT'],
  ['VA', 'Vancouver', 'OT MK AK'],
  ['OT', 'Ottawa', 'MK'],
  ['MK', 'Mackenzie', 'AK GR'],
  ['AK', 'Alasca', 'VD'],
  ['GR', 'Groenlândia', 'IS'],
  ['AR', 'Argentina', 'BR PE'],
  ['BR', 'Brasil', 'PE CO AG'],
  ['CO', 'Colômbia', 'PE'],
  ['PE', 'Peru', ''],
  ['IS', 'Islândia', 'IG'],
  ['IG', 'Inglaterra', 'FR AL SC'],
  ['FR', 'França', 'AG AL PO'],
  ['AL', 'Alemanha', 'PO'],
  ['PO', 'Polônia', 'MS EG OM'],
  ['MS', 'Moscou', 'SC OM OK AA'],
  ['SC', 'Suécia', ''],
  ['AG', 'Argélia', 'EG SU CG'],
  ['EG', 'Egito', 'SU OM'],
  ['SU', 'Sudão', 'CG MG AS'],
  ['CG', 'Congo', 'AS'],
  ['AS', 'África do Sul', 'MG'],
  ['MG', 'Madagascar', ''],
  ['SB', 'Sibéria', 'VD DD TC'],
  ['VD', 'Vladivostok', 'TC CN JP'],
  ['CN', 'China', 'MO JP VI ID AA OK TC'],
  ['JP', 'Japão', ''],
  ['VI', 'Vietnã', 'ID BO'],
  ['ID', 'Índia', 'AA OM SM'],
  ['OM', 'Oriente Médio', 'AA'],
  ['AA', 'Aral', 'OK DD'],
  ['OK', 'Omsk', 'DD MO'],
  ['DD', 'Dudinka', 'MO TC'],
  ['MO', 'Mongólia', 'TC'],
  ['TC', 'Tchita', ''],
  ['AU', 'Austrália', 'SM BO NG'],
  ['SM', 'Sumatra', ''],
  ['BO', 'Bornéu', 'NG'],
  ['NG', 'Nova Guiné', ''],
])
const classic = build('Clássico', 'risk-world', [
  ['CA', 'América Central', 'WUS EUS CO'],
  ['WUS', 'Oeste dos EUA', 'AB EUS ON'],
  ['EUS', 'Leste dos EUA', 'ON QC'],
  ['QC', 'Quebec', 'ON GL'],
  ['ON', 'Ontário', 'AB NWT GL'],
  ['AB', 'Alberta', 'NWT AK'],
  ['AK', 'Alasca', 'NWT KC'],
  ['NWT', 'Territórios do Noroeste', 'GL'],
  ['GL', 'Groenlândia', 'IL'],
  ['CO', 'Colômbia', 'BR PE'],
  ['AR', 'Argentina', 'BR PE'],
  ['BR', 'Brasil', 'PE NA'],
  ['PE', 'Peru', ''],
  ['UK', 'Ucrânia', 'NE SC SE ME AF UR'],
  ['SC', 'Escandinávia', 'IL NE GB'],
  ['NE', 'Europa Setentrional', 'SE WE GB'],
  ['SE', 'Europa Meridional', 'WE ME EG NA'],
  ['WE', 'Europa Ocidental', 'GB NA'],
  ['GB', 'Grã-Bretanha', 'IL'],
  ['IL', 'Islândia', ''],
  ['NA', 'Norte da África', 'EG CG EA'],
  ['EG', 'Egito', 'EA ME'],
  ['CG', 'Congo', 'EA SA'],
  ['EA', 'África Oriental', 'SA MG ME'],
  ['SA', 'África do Sul', 'MG'],
  ['MG', 'Madagascar', ''],
  ['SB', 'Sibéria', 'UR CN MO IR YK'],
  ['UR', 'Urais', 'CN AF'],
  ['AF', 'Afeganistão', 'ID ME CN'],
  ['YK', 'Iacútia', 'KC IR'],
  ['KC', 'Kamchatka', 'IR MO JP'],
  ['IR', 'Irkutsk', 'MO'],
  ['MO', 'Mongólia', 'CN JP'],
  ['JP', 'Japão', ''],
  ['CN', 'China', 'ID SM'],
  ['ID', 'Índia', 'SM ME'],
  ['ME', 'Oriente Médio', ''],
  ['SM', 'Sião', 'IS'],
  ['WA', 'Austrália Ocidental', 'EAS IS NG'],
  ['EAS', 'Austrália Oriental', 'NG'],
  ['IS', 'Indonésia', 'NG'],
  ['NG', 'Nova Guiné', ''],
])
const codes = 'MX CA NY LB VA OT MK AK GR AR BR CO PE'.split(' ')
const americas = build(
  'Américas',
  'americas',
  codes.map((code, i) => {
    const t = world.territories[code]
    return [code, t.name, t.neighbors.filter((n) => codes.indexOf(n) > i).join(' ')]
  }),
)
export const maps = { world, classic, americas }

if (typeof window !== 'undefined') {
  // Merge islands from the original vector drawing into clickable territories.
  const { paths } = window.jvm.Map.maps[world.vector]
  for (const [code, group] of Object.entries({
    SM: ['path2019', 'path1981'],
    NG: ['path1953'],
    IG: ['path1697'],
    JP: ['path1591', 'path1429'],
    AR: ['path283'],
  })) {
    paths[code] ??= { path: '' }
    for (const fragment of group) {
      paths[code].path += ' ' + paths[fragment].path.replace(/^m/, 'M')
      delete paths[fragment]
    }
  }
  window.jQuery.fn.vectorMap('addMap', americas.vector, {
    width: 265,
    height: 350,
    paths: Object.fromEntries(codes.map((code) => [code, { ...paths[code] }])),
  })
  for (const m of Object.values(maps)) {
    for (const [code, t] of Object.entries(m.territories))
      window.jvm.Map.maps[m.vector].paths[code].name = t.name
  }
}
