import { EXAMPLE_COUNTRIES, type ExampleCountry } from './exampleTypes'

export type QaPersona = { displayName: string; countryCode: ExampleCountry; nationality: string }
const names: Record<ExampleCountry, [string[], string[]]> = {
  GB: [
    ['James','Oliver','Harry','George','Jack','Charlie','William','Thomas','Henry','Noah','Arthur','Joshua','Freddie','Edward','Oscar','Daniel','Samuel','Benjamin','Max','Jacob','Alexander','Leo','Ethan','Archie','Lucas','Reuben','Harrison','Callum','Fraser','Angus','Ewan','Hamish','Lewis','Rhys','Owain','Harri','Morgan','Tomos','Patrick','Conor','Alfie','Hannah','Sophie','Emily','Grace','Isla','Amelia','Chloe','Freya','Alice','Lucy'],
    ['Smith','Jones','Williams','Brown','Taylor','Wilson','Davies','Evans','Johnson','Roberts','Walker','Robinson','Wood','Thompson','White','Hall','Green','Harris','Lewis','Martin','Jackson','Clarke','Wright','Cooper','King','Lee','Allen','Young','MacDonald','Campbell','McKay','Robertson','Stewart','Morgan','Thomas','McLaughlin'],
  ],
  BG: [['Georgi','Ivan','Dimitar','Nikolay','Petar','Aleksandar','Maria','Elena'],['Petrov','Ivanov','Dimitrov','Georgiev','Nikolov','Todorov','Petrova','Ivanova']],
  IE: [['Cian','Sean','Aoife','Niamh'],['Murphy','Kelly','Byrne','Walsh']],
  DE: [['Lukas','Felix','Anna','Lena'],['Weber','Fischer','Wagner','Becker']],
  FR: [['Julien','Hugo','Camille','Emma'],['Martin','Bernard','Dubois','Moreau']],
  ES: [['Pablo','Javier','Lucia','Elena'],['Garcia','Lopez','Martinez','Sanchez']],
  NL: [['Daan','Lars','Sanne','Emma'],['de Vries','Jansen','Bakker','Visser']],
  IT: [['Marco','Luca','Giulia','Sofia'],['Rossi','Bianchi','Romano','Ricci']],
  PT: [['Tiago','Miguel','Ines','Mariana'],['Silva','Santos','Ferreira','Costa']],
  US: [['Ethan','Mason','Avery','Madison'],['Miller','Davis','Anderson','Brooks']],
  CA: [['Liam','Owen','Olivia','Charlotte'],['Campbell','Wilson','Gagnon','Roy']],
  AU: [['Lachlan','Cooper','Matilda','Ruby'],['Wilson','Thompson','Mitchell','Hughes']],
}

export function createQaPersonas(countries: ExampleCountry[], random = Math.random, existingNames: string[] = []): QaPersona[] {
  const used = new Set(existingNames)
  return countries.map(countryCode => {
    const [first, last] = names[countryCode]
    let displayName = ''
    for (let attempt = 0; attempt < 100; attempt++) {
      const given = first[Math.floor(random() * first.length)]
      const surnames = countryCode === 'BG' ? last.filter(name => name.endsWith('a') === ['Maria', 'Elena'].includes(given)) : last
      const proposed = given + ' ' + surnames[Math.floor(random() * surnames.length)]
      if (!used.has(proposed)) { displayName = proposed; break }
    }
    if (!displayName) {
      const base = first[0] + ' ' + last[0]
      let suffix = 2
      displayName = base
      while (used.has(displayName)) displayName = base + ' ' + suffix++
    }
    used.add(displayName)
    return { displayName, countryCode, nationality: EXAMPLE_COUNTRIES[countryCode] }
  })
}

/** General admin previews remain UK-focused; library releases specify exact countries. */
export function pickUniqueQaPersonas(count: number): QaPersona[] {
  return createQaPersonas(Array.from({ length: count }, () => 'GB' as const))
}
