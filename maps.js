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
const continent = (name, bonus, codes) => ({ name, bonus, territories: codes.split(' ') })
world.continents = {
  northAmerica: continent('América do Norte', 5, 'MX CA NY LB VA OT MK AK GR'),
  southAmerica: continent('América do Sul', 2, 'AR BR CO PE'),
  europe: continent('Europa', 5, 'IS IG FR AL PO MS SC'),
  africa: continent('África', 3, 'AG EG SU CG AS MG'),
  asia: continent('Ásia', 7, 'SB VD CN JP VI ID OM AA OK DD MO TC'),
  oceania: continent('Oceania', 2, 'AU SM BO NG'),
}
classic.continents = {
  northAmerica: continent('América do Norte', 5, 'CA WUS EUS QC ON AB AK NWT GL'),
  southAmerica: continent('América do Sul', 2, 'CO AR BR PE'),
  europe: continent('Europa', 5, 'UK SC NE SE WE GB IL'),
  africa: continent('África', 3, 'NA EG CG EA SA MG'),
  asia: continent('Ásia', 7, 'SB UR AF YK KC IR MO JP CN ID ME SM'),
  oceania: continent('Oceania', 2, 'WA EAS IS NG'),
}
// The small map needs more than two continents for a two-continent mission to make sense.
americas.continents = {
  arctic: continent('América Ártica', 2, 'AK MK GR LB'),
  northAmerica: continent('América do Norte', 3, 'VA OT CA NY MX'),
  southAmerica: continent('América do Sul', 2, 'AR BR CO PE'),
}
export const maps = { world, classic, americas }
