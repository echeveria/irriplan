import { useSyncExternalStore } from 'react'

// Every word the interface shows, once per language. English is the shape the
// others must match: a missing or extra key in another catalog fails the
// type check. Sentences with something inside them are functions, so each
// language can order its words its own way.

const en = {
  locale: 'en',
  languageName: 'English',
  m: 'm',
  m2: 'm²',
  loading: 'Loading…',
  offline: 'The server cannot be reached.',
  tryDemo: 'Try it without an account',
  language: 'Language',

  tools: { select: 'Select', boundary: 'Boundary', tree: 'Tree', shrub: 'Shrub', obstacle: 'Obstacle', sprinkler: 'Sprinkler', drip: 'Drip line' },
  kinds: { tree: 'Tree', shrub: 'Shrub', obstacle: 'Obstacle', sprinkler: 'Sprinkler', drip: 'Drip line' },
  shortcut: (key: string) => `Key ${key}`,

  hints: {
    select: 'Click a thing to select it and drag to move it. Dragging empty ground moves the view; the wheel zooms.',
    boundary: 'Click the corners of the yard. Close it by clicking the first point or with Enter.',
    tree: 'Click where the tree stands. Esc goes back to Select.',
    shrub: 'Click where the shrub stands. Esc goes back to Select.',
    obstacle: 'Drag to outline a building, a path, or anything else that is not watered.',
    sprinkler: 'Click where the sprinkler will stand. Then set its reach and direction with the handles.',
    drip: 'Click along the route of the drip line. Finish with a double click or Enter.',
    iso: 'A view for looking. Drag to move it, zoom with the wheel, turn it with the button. Editing is done in Plan.',
    boundaryExists: 'The yard already has a boundary. A new one drawn here replaces it once closed. The corners of the present one move with Select.',
    startWithBoundary: 'Start with Boundary: click the corners of the yard to outline it.'
  },
  fit: 'Whole yard',
  rotate: 'Turn',
  rotateTitle: 'Turn the view a quarter',
  fitTitle: 'Show the whole yard',

  save: { saved: 'Saved', dirty: 'Unsaved changes…', saving: 'Saving…', error: 'Not saved. It will be tried again at the next change.' },
  demoNote: 'Trial without an account: kept in this browser only',

  editor: {
    plan: 'Plan', iso: 'Isometric',
    back: '← Projects', projectName: 'Project name', undo: 'Undo', redo: 'Redo', coverage: 'Coverage',
    cannotOpen: 'The project cannot be opened.', toProjects: 'To the projects',
    selected: 'Selected', nothingSelected: 'Nothing is selected. Click a thing with the Select tool.',
    yardArea: 'Yard area', plantable: 'To be watered', watered: 'Watered', dry: 'Dry',
    overlap: 'By two or more sprinklers', withDrip: 'By drip',
    legendOnce: 'one sprinkler', legendTwice: 'two or more', legendDrip: 'drip', legendDry: 'dry',
    inTheWay: 'In the way', inPlan: 'In the plan'
  },

  props: {
    canopy: 'Canopy, radius (m)', trunk: 'Trunk, radius (m)', treeNote: 'Water stops only at the trunk; the canopy is for orientation.',
    radius: 'Radius (m)', shrubNote: 'A shrub stops the spray across its whole width.',
    width: 'Width (m)', length: 'Length (m)', obstacleNote: 'Not watered, and it stops the spray.',
    reach: 'Reach (m)', sweep: 'Arc (°)', direction: 'Direction (°)', directionNote: '0° points right, 90° down.',
    dripWidth: 'Width of the wet strip (m)', dripLength: (length: string) => `Length: ${length}`,
    height: 'Height (m)', heightNote: 'The height shows in the isometric view only; coverage is worked out in plan.',
    x: 'X (m)', y: 'Y (m)', remove: 'Delete'
  },

  warn: {
    drawBoundary: 'Draw the boundary of the yard to see the coverage.',
    outside: (name: string) => `${name} is outside the yard.`,
    onObstacle: (name: string) => `${name} stands on an obstacle.`,
    blocked: (name: string, share: string, blockers: string) => `${name}: ${share} of its reach stays dry because of ${blockers}.`,
    overspray: (name: string, share: string) => `${name}: ${share} of its water lands outside the yard.`,
    dry: (size: string, share: string) => `${size} stays dry, ${share} of the area to be watered.`,
    allGood: 'Everything to be watered is covered and nothing is in the way.',
    addWatering: 'Add sprinklers or a drip line to see the coverage.'
  },

  errors: {
    'bad-email': 'That does not look like an email address.',
    'bad-password': 'The password must be at least 8 characters.',
    'bad-credentials': 'Wrong email or password.',
    'email-taken': 'There is already an account with this email.',
    'registration-closed': 'Registration is closed.',
    'too-many-attempts': 'Too many attempts. Try again in a while.',
    'not-logged-in': 'The session has expired. Log in again.',
    'no-such-project': 'There is no such project.',
    'bad-name': 'The name must be between 1 and 100 characters.',
    'too-many-projects': 'The limit of projects has been reached.',
    offline: 'The server cannot be reached.',
    other: 'Something went wrong. Try again.'
  },

  login: {
    tagline: 'Outline the yard, place trees and shrubs, add sprinklers and drip lines, and see what stays dry.',
    logIn: 'Log in', newAccount: 'New account', email: 'Email', password: 'Password', passwordRule: 'At least 8 characters.',
    submitLogin: 'Log in', submitRegister: 'Create account'
  },

  projects: {
    title: 'Projects', placeholder: 'Name of a new project, for example “The town park”', create: 'New project',
    sample: 'Sample yard', sampleName: 'Sample yard',
    none: 'No projects yet. Make a new one or start from the sample yard.',
    changed: (when: string) => `changed ${when}`, remove: 'Delete',
    confirmRemove: (name: string) => `Delete “${name}”? This cannot be undone.`, logOut: 'Log out'
  }
}

export type Strings = typeof en

const bg: Strings = {
  locale: 'bg-BG',
  languageName: 'Български',
  m: 'м',
  m2: 'м²',
  loading: 'Зарежда се…',
  offline: 'Няма връзка със сървъра.',
  tryDemo: 'Пробвай без акаунт',
  language: 'Език',

  tools: { select: 'Избор', boundary: 'Граница', tree: 'Дърво', shrub: 'Храст', obstacle: 'Препятствие', sprinkler: 'Разпръсквач', drip: 'Капково' },
  kinds: { tree: 'Дърво', shrub: 'Храст', obstacle: 'Препятствие', sprinkler: 'Разпръсквач', drip: 'Капкова линия' },
  shortcut: key => `Клавиш ${key}`,

  hints: {
    select: 'Щракни върху обект, за да го избереш, и го влачи, за да го преместиш. Влаченето на празно място мести изгледа, колелцето приближава.',
    boundary: 'Щракай по ъглите на двора. Затвори с щракване върху първата точка или с Enter.',
    tree: 'Щракни там, където е дървото. Esc връща към Избор.',
    shrub: 'Щракни там, където е храстът. Esc връща към Избор.',
    obstacle: 'Влачи, за да очертаеш постройка, пътека или друго, което не се полива.',
    sprinkler: 'Щракни там, където ще стои разпръсквачът. После нагласи обхвата и посоката с дръжките.',
    drip: 'Щракай по трасето на капковия маркуч. Завърши с двойно щракване или с Enter.',
    iso: 'Изглед за разглеждане. Влачи, за да го местиш, колелцето приближава, бутонът го завърта. Редактира се в План.',
    boundaryExists: 'Дворът вече има граница. Нова, начертана оттук, ще я замени, щом я затвориш. Ъглите на сегашната се местят с Избор.',
    startWithBoundary: 'Започни с Граница: щракай по ъглите на двора, за да го очертаеш.'
  },
  fit: 'Целият двор',
  rotate: 'Завърти',
  rotateTitle: 'Завърти изгледа на четвърт оборот',
  fitTitle: 'Покажи целия двор',

  save: { saved: 'Запазено', dirty: 'Има промени…', saving: 'Запазва се…', error: 'Не се запази. Ще опитам пак при следващата промяна.' },
  demoNote: 'Проба без акаунт: пази се само в този браузър',

  editor: {
    plan: 'План', iso: 'Изометрия',
    back: '← Проекти', projectName: 'Име на проекта', undo: 'Отмени', redo: 'Върни', coverage: 'Покритие',
    cannotOpen: 'Проектът не може да се отвори.', toProjects: 'Към проектите',
    selected: 'Избрано', nothingSelected: 'Нищо не е избрано. Щракни върху обект с инструмента Избор.',
    yardArea: 'Площ на двора', plantable: 'За поливане', watered: 'Полято', dry: 'Сухо',
    overlap: 'От два и повече разпръсквача', withDrip: 'С капково',
    legendOnce: 'един разпръсквач', legendTwice: 'два и повече', legendDrip: 'капково', legendDry: 'сухо',
    inTheWay: 'Какво пречи', inPlan: 'В плана'
  },

  props: {
    canopy: 'Корона, радиус (м)', trunk: 'Ствол, радиус (м)', treeNote: 'Водата спира само в ствола; короната е за ориентир.',
    radius: 'Радиус (м)', shrubNote: 'Храстът спира струята по цялата си ширина.',
    width: 'Ширина (м)', length: 'Дължина (м)', obstacleNote: 'Не се полива и спира струята.',
    reach: 'Обхват (м)', sweep: 'Ъгъл на поливане (°)', direction: 'Посока (°)', directionNote: '0° сочи надясно, 90° надолу.',
    dripWidth: 'Ширина на мократа ивица (м)', dripLength: length => `Дължина: ${length}`,
    height: 'Височина (м)', heightNote: 'Височината се вижда само в изометрията; покритието се смята в план.',
    x: 'X (м)', y: 'Y (м)', remove: 'Изтрий'
  },

  warn: {
    drawBoundary: 'Начертай границата на двора, за да се види покритието.',
    outside: name => `${name} е извън двора.`,
    onObstacle: name => `${name} е върху препятствие.`,
    blocked: (name, share, blockers) => `${name}: ${share} от обхвата му остава сух заради ${blockers}.`,
    overspray: (name, share) => `${name}: ${share} от водата пада извън двора.`,
    dry: (size, share) => `Сухи остават ${size}, ${share} от площта за поливане.`,
    allGood: 'Всичко за поливане е покрито и нищо не пречи.',
    addWatering: 'Сложи разпръсквачи или капково, за да се види покритието.'
  },

  errors: {
    'bad-email': 'Това не прилича на имейл адрес.',
    'bad-password': 'Паролата трябва да е поне 8 знака.',
    'bad-credentials': 'Грешен имейл или парола.',
    'email-taken': 'Вече има акаунт с този имейл.',
    'registration-closed': 'Регистрацията е затворена.',
    'too-many-attempts': 'Твърде много опити. Опитай пак след малко.',
    'not-logged-in': 'Сесията е изтекла. Влез отново.',
    'no-such-project': 'Няма такъв проект.',
    'bad-name': 'Името трябва да е между 1 и 100 знака.',
    'too-many-projects': 'Достигнат е лимитът от проекти.',
    offline: 'Няма връзка със сървъра.',
    other: 'Нещо се обърка. Опитай пак.'
  },

  login: {
    tagline: 'Очертай двора, нареди дървета и храсти, сложи разпръсквачи и капково и виж какво остава сухо.',
    logIn: 'Вход', newAccount: 'Нов акаунт', email: 'Имейл', password: 'Парола', passwordRule: 'Поне 8 знака.',
    submitLogin: 'Влез', submitRegister: 'Направи акаунт'
  },

  projects: {
    title: 'Проекти', placeholder: 'Име на нов проект, например „Градският парк“', create: 'Нов проект',
    sample: 'Примерен двор', sampleName: 'Примерен двор',
    none: 'Още няма проекти. Направи нов или започни от примерния двор.',
    changed: when => `променен ${when}`, remove: 'Изтрий',
    confirmRemove: name => `Да изтрия ли „${name}“? Това не може да се върне.`, logOut: 'Изход'
  }
}

/** To add a language: write its catalog above and list it here. */
export const LANGUAGES = { en, bg } as const
export type Language = keyof typeof LANGUAGES

const KEY = 'irriplan-language'
const isLanguage = (code: unknown): code is Language => typeof code === 'string' && Object.hasOwn(LANGUAGES, code)

// The choice made here, else the browser's own languages in their order, else English.
function initial(): Language {
  try {
    const saved = window.localStorage.getItem(KEY)
    if (isLanguage(saved)) return saved
  } catch { /* storage is off: go by the browser */ }
  for (const tag of navigator.languages ?? [navigator.language]) {
    const code = tag.toLowerCase().split('-')[0]
    if (isLanguage(code)) return code
  }
  return 'en'
}

let current: Language = initial()
const listeners = new Set<() => void>()
document.documentElement.lang = current

export function setLanguage(next: Language) {
  if (next === current) return
  current = next
  document.documentElement.lang = next
  try { window.localStorage.setItem(KEY, next) } catch { /* it lasts for this visit only */ }
  for (const listener of listeners) listener()
}

/** The catalog in use, for code that is not a component. */
export const tr = (): Strings => LANGUAGES[current]

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The language in use; the component draws again when it changes. */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, () => current)
}

/** The catalog in use; the component draws again when the language changes. */
export function useT(): Strings {
  return LANGUAGES[useLanguage()]
}
