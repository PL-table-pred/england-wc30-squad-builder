import type { Player, PoolTier } from '../types/player'

function p(
  id: string,
  name: string,
  position: Player['position'],
  subPosition: Player['subPosition'],
  birthYear: number,
  currentClub: string,
  poolTier?: PoolTier,
): Player {
  return {
    id,
    name,
    position,
    subPosition,
    birthYear,
    currentClub,
    ...(poolTier ? { poolTier } : {}),
  }
}

export const PLAYERS: Player[] = [
  // Goalkeepers
  p('gk-trafford', 'James Trafford', 'GK', 'GK', 2002, 'Man City'),
  p('gk-beadle', 'James Beadle', 'GK', 'GK', 2003, 'Brighton'),
  p('gk-ramsdale', 'Aaron Ramsdale', 'GK', 'GK', 1998, 'Newcastle'),
  p('gk-henderson', 'Dean Henderson', 'GK', 'GK', 1997, 'Crystal Palace'),
  p('gk-pickford', 'Jordan Pickford', 'GK', 'GK', 1994, 'Everton'),
  p('gk-woodman', 'Freddie Woodman', 'GK', 'GK', 1997, 'Preston'),
  // U21 / U18 goalkeepers
  p('gk-sharman-lowe', 'Teddy Sharman-Lowe', 'GK', 'GK', 2003, 'Chelsea', 'u21'),
  p('gk-simkin', 'Tommy Simkin', 'GK', 'GK', 2005, 'Stoke', 'u21'),
  p('gk-setford', 'Tommy Setford', 'GK', 'GK', 2006, 'Arsenal', 'u21'),
  p('gk-bernal', 'Freddy Bernal', 'GK', 'GK', 2008, 'Chelsea', 'u18'),
  p('gk-hooper', 'Finley Hooper', 'GK', 'GK', 2008, 'West Ham', 'u18'),
  p('gk-moody', 'Dylan Moody', 'GK', 'GK', 2008, 'Southampton', 'u18'),

  // Defenders
  p('def-guehi', 'Marc Guéhi', 'DEF', 'CB', 2000, 'Crystal Palace'),
  p('def-colwill', 'Levi Colwill', 'DEF', 'CB', 2003, 'Chelsea'),
  p('def-quansah', 'Jarell Quansah', 'DEF', 'CB', 2003, 'Liverpool'),
  p('def-stones', 'John Stones', 'DEF', 'CB', 1994, 'Man City'),
  p('def-konsa', 'Ezri Konsa', 'DEF', 'CB', 1997, 'Aston Villa'),
  p('def-chalobah', 'Trevoh Chalobah', 'DEF', 'CB', 1999, 'Chelsea'),
  p('def-cresswell', 'Charlie Cresswell', 'DEF', 'CB', 2003, 'Toulouse'),
  p('def-anderson', 'Jarrad Branthwaite', 'DEF', 'CB', 2002, 'Everton'),
  p('def-livramento', 'Tino Livramento', 'DEF', 'RB', 2002, 'Newcastle'),
  p('def-james', 'Reece James', 'DEF', 'RB', 1999, 'Chelsea'),
  p('def-alexander-arnold', 'Trent Alexander-Arnold', 'DEF', 'RB', 1998, 'Real Madrid'),
  p('def-white', 'Ben White', 'DEF', 'RB', 1997, 'Arsenal'),
  p('def-lewis', 'Rico Lewis', 'DEF', 'RB', 2004, 'Man City'),
  p('def-shaw', 'Luke Shaw', 'DEF', 'LB', 1995, 'Man Utd'),
  p('def-hall', 'Lewis Hall', 'DEF', 'LB', 2004, 'Newcastle'),
  p('def-lewis-skelly', 'Myles Lewis-Skelly', 'DEF', 'LB', 2006, 'Arsenal'),
  p('def-gilchrist', 'Alfie Gilchrist', 'DEF', 'RB', 2003, 'Chelsea'),
  p('def-oreilly', "Nico O'Reilly", 'DEF', 'LB', 2005, 'Man City'),
  p('def-trippier', 'Kieran Trippier', 'DEF', 'RB', 1990, 'Newcastle'),
  p('def-wan-bissaka', 'Aaron Wan-Bissaka', 'DEF', 'RB', 1997, 'West Ham'),
  p('def-harwood-bellis', 'Taylor Harwood-Bellis', 'DEF', 'CB', 2002, 'Southampton'),
  p('def-spence', 'Djed Spence', 'DEF', 'LB', 2000, 'Spurs'),
  // U21 / U18 defenders
  p('def-edwards', 'Ronnie Edwards', 'DEF', 'CB', 2003, 'Southampton', 'u21'),
  p('def-egan-riley', 'CJ Egan-Riley', 'DEF', 'CB', 2003, 'Burnley', 'u21'),
  p('def-norton-cuffy', 'Brooke Norton-Cuffy', 'DEF', 'RB', 2005, 'Genoa', 'u21'),
  p('def-acheampong', 'Josh Acheampong', 'DEF', 'RB', 2005, 'Chelsea', 'u21'),
  p('def-alleyne', 'Max Alleyne', 'DEF', 'CB', 2006, 'Man City', 'u21'),
  p('def-nelson', 'Ben Nelson', 'DEF', 'CB', 2004, 'Leicester', 'u21'),
  p('def-phillips', 'Ashley Phillips', 'DEF', 'CB', 2005, 'Stoke', 'u21'),
  p('def-small', 'Thierry Small', 'DEF', 'LB', 2004, 'Preston', 'u21'),
  p('def-benamar', 'Dean Benamar', 'DEF', 'CB', 2008, 'Crystal Palace', 'u18'),
  p('def-braithwaite', 'Kaden Braithwaite', 'DEF', 'CB', 2008, 'Man City', 'u18'),
  p('def-emenalo', 'Landon Emenalo', 'DEF', 'CB', 2008, 'Chelsea', 'u18'),
  p('def-hardy', 'Malachi Hardy', 'DEF', 'LB', 2008, 'Spurs', 'u18'),
  p('def-headley', 'Dante Headley', 'DEF', 'CB', 2008, 'Man City', 'u18'),
  p('def-helafu', 'Yuel Helafu', 'DEF', 'CB', 2008, 'Man Utd', 'u18'),
  p('def-kukonki', 'Godwill Kukonki', 'DEF', 'CB', 2008, 'Man Utd', 'u18'),
  p('def-mills', 'Albert Mills', 'DEF', 'RB', 2008, 'Man Utd', 'u18'),

  // Midfielders
  p('mid-bellingham', 'Jude Bellingham', 'MID', 'CM', 2003, 'Real Madrid'),
  p('mid-rice', 'Declan Rice', 'MID', 'CDM', 1999, 'Arsenal'),
  p('mid-foden', 'Phil Foden', 'MID', 'CAM', 2000, 'Man City'),
  p('mid-palmer', 'Cole Palmer', 'MID', 'CAM', 2002, 'Chelsea'),
  p('mid-mainoo', 'Kobbie Mainoo', 'MID', 'CM', 2005, 'Man Utd'),
  p('mid-wharton', 'Adam Wharton', 'MID', 'CDM', 2004, 'Crystal Palace'),
  p('mid-gallagher', 'Conor Gallagher', 'MID', 'CM', 2000, 'Atletico Madrid'),
  p('mid-elliott', 'Harvey Elliott', 'MID', 'CM', 2003, 'Liverpool'),
  p('mid-gibbs-white', 'Morgan Gibbs-White', 'MID', 'CAM', 2000, 'Nottm Forest'),
  p('mid-eze', 'Eberechi Eze', 'MID', 'CAM', 1998, 'Arsenal'),
  p('mid-jones', 'Curtis Jones', 'MID', 'CM', 2001, 'Liverpool'),
  p('mid-anderson', 'Elliot Anderson', 'MID', 'CM', 2002, 'Nottm Forest'),
  p('mid-maddison', 'James Maddison', 'MID', 'CAM', 1996, 'Spurs'),
  p('mid-bellingham-jobe', 'Jobe Bellingham', 'MID', 'CM', 2005, 'Sunderland'),
  p('mid-cook', 'Lewis Cook', 'MID', 'CDM', 1997, 'Bournemouth'),
  p('mid-henderson', 'Jordan Henderson', 'MID', 'CM', 1990, 'Brentford'),
  p('mid-gray', 'Archie Gray', 'MID', 'CM', 2006, 'Spurs'),
  p('mid-nwaneri', 'Ethan Nwaneri', 'MID', 'CAM', 2007, 'Arsenal'),
  p('mid-alex-scott', 'Alex Scott', 'MID', 'CM', 2003, 'Bournemouth'),
  p('mid-mount', 'Mason Mount', 'MID', 'CAM', 1999, 'Man Utd'),
  p('mid-phillips', 'Kalvin Phillips', 'MID', 'CDM', 1995, 'Ipswich'),
  // U21 / U18 midfielders
  p('mid-hackney', 'Hayden Hackney', 'MID', 'CDM', 2003, 'Middlesbrough', 'u21'),
  p('mid-hinshelwood', 'Jack Hinshelwood', 'MID', 'CM', 2005, 'Brighton', 'u21'),
  p('mid-morton', 'Tyler Morton', 'MID', 'CM', 2002, 'Liverpool', 'u21'),
  p('mid-fisher', 'Kellen Fisher', 'MID', 'CM', 2006, 'Norwich', 'u21'),
  p('mid-peck', 'Sydie Peck', 'MID', 'CM', 2006, 'Sheffield Utd', 'u21'),
  p('mid-gorman', 'Finlay Gorman', 'MID', 'CM', 2008, 'Man City', 'u18'),
  p('mid-howell', 'Harry Howell', 'MID', 'CM', 2008, 'Brighton', 'u18'),
  p('mid-ibrahim', 'Ifeoluwa Ibrahim', 'MID', 'CM', 2008, 'Arsenal', 'u18'),
  p('mid-miles', 'Harrison Miles', 'MID', 'CM', 2008, 'Man City', 'u18'),
  p('mid-page', 'Louis Page', 'MID', 'CM', 2008, 'Leicester', 'u18'),
  p('mid-walsh', 'Reggie Walsh', 'MID', 'CM', 2008, 'Chelsea', 'u18'),

  // Forwards
  p('fwd-saka', 'Bukayo Saka', 'FWD', 'RW', 2001, 'Arsenal'),
  p('fwd-madueke', 'Noni Madueke', 'FWD', 'RW', 2002, 'Arsenal'),
  p('fwd-gordon', 'Anthony Gordon', 'FWD', 'LW', 2001, 'Newcastle'),
  p('fwd-bowen', 'Jarrod Bowen', 'FWD', 'RW', 1996, 'West Ham'),
  p('fwd-watkins', 'Ollie Watkins', 'FWD', 'ST', 1995, 'Aston Villa'),
  p('fwd-kane', 'Harry Kane', 'FWD', 'ST', 1993, 'Bayern Munich'),
  p('fwd-toney', 'Ivan Toney', 'FWD', 'ST', 1996, 'Al-Ahli'),
  p('fwd-solanke', 'Dominic Solanke', 'FWD', 'ST', 1997, 'Spurs'),
  p('fwd-delap', 'Liam Delap', 'FWD', 'ST', 2003, 'Chelsea'),
  p('fwd-gittens', 'Jamie Bynoe-Gittens', 'FWD', 'LW', 2004, 'Dortmund'),
  p('fwd-scarlett', 'Dane Scarlett', 'FWD', 'ST', 2004, 'Spurs'),
  p('fwd-lankshear', 'Will Lankshear', 'FWD', 'ST', 2004, 'Spurs'),
  p('fwd-wilson', 'Callum Wilson', 'FWD', 'ST', 1992, 'West Ham'),
  p('fwd-barnes', 'Harvey Barnes', 'FWD', 'LW', 1997, 'Newcastle'),
  p('fwd-amo-ameyaw', 'Samuel Amo-Ameyaw', 'FWD', 'RW', 2006, 'Strasbourg'),
  p('fwd-sterling', 'Raheem Sterling', 'FWD', 'LW', 1994, 'Arsenal'),
  p('fwd-rashford', 'Marcus Rashford', 'FWD', 'LW', 1997, 'Aston Villa'),
  p('fwd-nketiah', 'Eddie Nketiah', 'FWD', 'ST', 1999, 'Crystal Palace'),
  p('fwd-broja', 'Armando Broja', 'FWD', 'ST', 2001, 'Burnley'),
  // U21 / U18 forwards
  p('fwd-hutchinson', 'Omari Hutchinson', 'FWD', 'RW', 2003, 'Ipswich', 'u21'),
  p('fwd-iling-jnr', 'Sam Iling-Junior', 'FWD', 'LW', 2004, 'Aston Villa', 'u21'),
  p('fwd-mcatee', 'James McAtee', 'FWD', 'CAM', 2002, 'Man City', 'u21'),
  p('fwd-rowe', 'Jonathan Rowe', 'FWD', 'LW', 2003, 'Marseille', 'u21'),
  p('fwd-stansfield', 'Jay Stansfield', 'FWD', 'ST', 2002, 'Birmingham', 'u21'),
  p('fwd-dibling', 'Tyler Dibling', 'FWD', 'RW', 2006, 'Everton', 'u21'),
  p('fwd-esse', 'Romain Esse', 'FWD', 'RW', 2005, 'Coventry', 'u21'),
  p('fwd-george', 'Tyrique George', 'FWD', 'LW', 2006, 'Everton', 'u21'),
  p('fwd-king', 'Josh King', 'FWD', 'ST', 2006, 'Fulham', 'u21'),
  p('fwd-mubama', 'Divin Mubama', 'FWD', 'ST', 2004, 'Stoke', 'u21'),
  p('fwd-fellows', 'Tom Fellows', 'FWD', 'RW', 2003, 'West Brom', 'u21'),
  p('fwd-ezenwata', 'Chizaram Ezenwata', 'FWD', 'ST', 2008, 'Chelsea', 'u18'),
  p('fwd-heskey', 'Reigan Heskey', 'FWD', 'ST', 2008, 'Man City', 'u18'),
  p('fwd-mcaidoo', 'Ryan McAidoo', 'FWD', 'ST', 2008, 'Man City', 'u18'),
  p('fwd-monga', 'Jeremy Monga', 'FWD', 'LW', 2008, 'Leicester', 'u18'),
  p('fwd-rodriguez', 'Alejandro Rodriguez', 'FWD', 'ST', 2008, 'Annecy', 'u18'),
  p('fwd-thompson', 'Tynan Thompson', 'FWD', 'ST', 2008, 'Spurs', 'u18'),
]

export const PLAYERS_BY_ID = Object.fromEntries(PLAYERS.map((player) => [player.id, player])) as Record<
  string,
  Player
>

// Retain these IDs for historical links, but never offer them as England picks.
// Sources: UEFA Albania player record (Broja), West Ham international bio (Wan-Bissaka).
export const INELIGIBLE_PLAYER_IDS = ['fwd-broja', 'def-wan-bissaka'] as const
export const ENGLAND_PLAYERS = PLAYERS.filter(player =>
  !INELIGIBLE_PLAYER_IDS.some(id => id === player.id))

export function getPlayer(id: string): Player | undefined {
  return PLAYERS_BY_ID[id]
}
