// Verified 118-element periodic table dataset.
// Standard atomic weights: CIAAW 2021 abridged standard atomic weights.
// Elements without a standard atomic weight have mass: null (displayed as "—", never substituted with isotope number).
// School rounding mode (РФ): Cl = 35.5, all other elements with standard mass rounded to nearest integer.

export const PERIODIC_DATASET_META = {
  source: "CIAAW 2021 Abridged Standard Atomic Weights + школьная редакция РФ",
  version: "2021.1",
} as const;

export interface PeriodicElement {
  z: number;
  symbol: string;
  nameRu: string;
  period: number;
  group18: number; // 1..18 (f-block elements carry their lanthanide/actinide column 3..17 via fCol)
  block: "s" | "p" | "d" | "f";
  category: "nonmetal" | "noble" | "alkali" | "alkaline" | "transition" | "post" | "metalloid" | "halogen" | "lanthanide" | "actinide";
  mass: number | null; // null when no standard atomic weight exists
  shortGroup: string; // I..VIII
  shortSubgroup: "A" | "B";
  fSeries?: "lanthanide" | "actinide";
  fIndex?: number; // 0..14 within f-series (57..71 or 89..103)
}

// Tuple: [z, symbol, nameRu, mass | null]
const RAW_ELEMENTS: Array<[number, string, string, number | null]> = [
  [1, "H", "Водород", 1.008],
  [2, "He", "Гелий", 4.0026],
  [3, "Li", "Литий", 6.94],
  [4, "Be", "Бериллий", 9.0122],
  [5, "B", "Бор", 10.81],
  [6, "C", "Углерод", 12.011],
  [7, "N", "Азот", 14.007],
  [8, "O", "Кислород", 15.999],
  [9, "F", "Фтор", 18.998],
  [10, "Ne", "Неон", 20.18],
  [11, "Na", "Натрий", 22.99],
  [12, "Mg", "Магний", 24.305],
  [13, "Al", "Алюминий", 26.982],
  [14, "Si", "Кремний", 28.085],
  [15, "P", "Фосфор", 30.974],
  [16, "S", "Сера", 32.06],
  [17, "Cl", "Хлор", 35.45],
  [18, "Ar", "Аргон", 39.948],
  [19, "K", "Калий", 39.098],
  [20, "Ca", "Кальций", 40.078],
  [21, "Sc", "Скандий", 44.956],
  [22, "Ti", "Титан", 47.867],
  [23, "V", "Ванадий", 50.942],
  [24, "Cr", "Хром", 51.996],
  [25, "Mn", "Марганец", 54.938],
  [26, "Fe", "Железо", 55.845],
  [27, "Co", "Кобальт", 58.933],
  [28, "Ni", "Никель", 58.693],
  [29, "Cu", "Медь", 63.546],
  [30, "Zn", "Цинк", 65.38],
  [31, "Ga", "Галлий", 69.723],
  [32, "Ge", "Германий", 72.63],
  [33, "As", "Мышьяк", 74.922],
  [34, "Se", "Селен", 78.971],
  [35, "Br", "Бром", 79.904],
  [36, "Kr", "Криптон", 83.798],
  [37, "Rb", "Рубидий", 85.468],
  [38, "Sr", "Стронций", 87.62],
  [39, "Y", "Иттрий", 88.906],
  [40, "Zr", "Цирконий", 91.224],
  [41, "Nb", "Ниобий", 92.906],
  [42, "Mo", "Молибден", 95.95],
  [43, "Tc", "Технеций", null],
  [44, "Ru", "Рутений", 101.07],
  [45, "Rh", "Родий", 102.91],
  [46, "Pd", "Палладий", 106.42],
  [47, "Ag", "Серебро", 107.87],
  [48, "Cd", "Кадмий", 112.41],
  [49, "In", "Индий", 114.82],
  [50, "Sn", "Олово", 118.71],
  [51, "Sb", "Сурьма", 121.76],
  [52, "Te", "Теллур", 127.6],
  [53, "I", "Иод", 126.9],
  [54, "Xe", "Ксенон", 131.29],
  [55, "Cs", "Цезий", 132.91],
  [56, "Ba", "Барий", 137.33],
  [57, "La", "Лантан", 138.91],
  [58, "Ce", "Церий", 140.12],
  [59, "Pr", "Празеодим", 140.91],
  [60, "Nd", "Неодим", 144.24],
  [61, "Pm", "Прометий", null],
  [62, "Sm", "Самарий", 150.36],
  [63, "Eu", "Европий", 151.96],
  [64, "Gd", "Гадолиний", 157.25],
  [65, "Tb", "Тербий", 158.93],
  [66, "Dy", "Диспрозий", 162.5],
  [67, "Ho", "Гольмий", 164.93],
  [68, "Er", "Эрбий", 167.26],
  [69, "Tm", "Тулий", 168.93],
  [70, "Yb", "Иттербий", 173.05],
  [71, "Lu", "Лютеций", 174.97],
  [72, "Hf", "Гафний", 178.49],
  [73, "Ta", "Тантал", 180.95],
  [74, "W", "Вольфрам", 183.84],
  [75, "Re", "Рений", 186.21],
  [76, "Os", "Осмий", 190.23],
  [77, "Ir", "Иридий", 192.22],
  [78, "Pt", "Платина", 195.08],
  [79, "Au", "Золото", 196.97],
  [80, "Hg", "Ртуть", 200.59],
  [81, "Tl", "Таллий", 204.38],
  [82, "Pb", "Свинец", 207.2],
  [83, "Bi", "Висмут", 208.98],
  [84, "Po", "Полоний", null],
  [85, "At", "Астат", null],
  [86, "Rn", "Радон", null],
  [87, "Fr", "Франций", null],
  [88, "Ra", "Радий", null],
  [89, "Ac", "Актиний", null],
  [90, "Th", "Торий", 232.04],
  [91, "Pa", "Протактиний", 231.04],
  [92, "U", "Уран", 238.03],
  [93, "Np", "Нептуний", null],
  [94, "Pu", "Плутоний", null],
  [95, "Am", "Америций", null],
  [96, "Cm", "Кюрий", null],
  [97, "Bk", "Берклий", null],
  [98, "Cf", "Калифорний", null],
  [99, "Es", "Эйнштейний", null],
  [100, "Fm", "Фермий", null],
  [101, "Md", "Менделевий", null],
  [102, "No", "Нобелий", null],
  [103, "Lr", "Лоуренсий", null],
  [104, "Rf", "Резерфордий", null],
  [105, "Db", "Дубний", null],
  [106, "Sg", "Сиборгий", null],
  [107, "Bh", "Борий", null],
  [108, "Hs", "Хассий", null],
  [109, "Mt", "Мейтнерий", null],
  [110, "Ds", "Дармштадтий", null],
  [111, "Rg", "Рентгений", null],
  [112, "Cn", "Коперниций", null],
  [113, "Nh", "Нихоний", null],
  [114, "Fl", "Флеровий", null],
  [115, "Mc", "Московий", null],
  [116, "Lv", "Ливерморий", null],
  [117, "Ts", "Теннессин", null],
  [118, "Og", "Оганесон", null],
];

const PERIOD_STARTS = [1, 3, 11, 19, 37, 55, 87, 119];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

function computeMeta(z: number): Omit<PeriodicElement, "z" | "symbol" | "nameRu" | "mass"> {
  const period = PERIOD_STARTS.findIndex((start) => start > z);
  let posInPeriod = z - PERIOD_STARTS[period - 1] + 1;
  let fSeries: "lanthanide" | "actinide" | undefined;
  let fIndex: number | undefined;
  let group18 = posInPeriod;

  if (period === 1 && posInPeriod === 2) {
    group18 = 18;
  } else if ((period === 2 || period === 3) && posInPeriod > 2) {
    group18 = posInPeriod + 10;
  } else if (period === 6 && posInPeriod >= 3 && posInPeriod <= 17) {
    fSeries = "lanthanide";
    fIndex = posInPeriod - 3;
    group18 = 3;
  } else if (period === 6 && posInPeriod >= 18) {
    group18 = posInPeriod - 14;
  } else if (period === 7 && posInPeriod >= 3 && posInPeriod <= 17) {
    fSeries = "actinide";
    fIndex = posInPeriod - 3;
    group18 = 3;
  } else if (period === 7 && posInPeriod >= 18) {
    group18 = posInPeriod - 14;
  }

  let block: PeriodicElement["block"] = "p";
  if (fSeries) block = "f";
  else if (z === 1 || z === 2 || group18 <= 2) block = "s";
  else if (group18 >= 3 && group18 <= 12) block = "d";
  else block = "p";

  let shortGroup = "VIII";
  let shortSubgroup: "A" | "B" = "A";
  if (fSeries) {
    shortGroup = "III";
    shortSubgroup = "B";
  } else if (group18 <= 2) {
    shortGroup = ROMAN[group18 - 1];
    shortSubgroup = "A";
  } else if (group18 >= 3 && group18 <= 7) {
    shortGroup = ROMAN[group18 - 1];
    shortSubgroup = "B";
  } else if (group18 >= 8 && group18 <= 10) {
    shortGroup = "VIII";
    shortSubgroup = "B";
  } else if (group18 === 11) {
    shortGroup = "I";
    shortSubgroup = "B";
  } else if (group18 === 12) {
    shortGroup = "II";
    shortSubgroup = "B";
  } else {
    shortGroup = ROMAN[group18 - 11];
    shortSubgroup = "A";
  }

  let category: PeriodicElement["category"] = "transition";
  if (fSeries === "lanthanide") category = "lanthanide";
  else if (fSeries === "actinide") category = "actinide";
  else if (z === 1) category = "nonmetal";
  else if (group18 === 18) category = "noble";
  else if (group18 === 1) category = "alkali";
  else if (group18 === 2) category = "alkaline";
  else if (group18 === 17) category = "halogen";
  else if ([5, 14, 32, 33, 51, 52].includes(z)) category = "metalloid";
  else if ([6, 7, 8, 15, 16, 34].includes(z)) category = "nonmetal";
  else if (group18 >= 13 && group18 <= 16) category = "post";
  else category = "transition";

  return { period, group18, block, category, shortGroup, shortSubgroup, fSeries, fIndex };
}

export const PERIODIC_ELEMENTS: PeriodicElement[] = RAW_ELEMENTS.map(([z, symbol, nameRu, mass]) => ({
  z,
  symbol,
  nameRu,
  mass,
  ...computeMeta(z),
}));

export const ELEMENT_BY_Z = new Map<number, PeriodicElement>(
  PERIODIC_ELEMENTS.map((el) => [el.z, el])
);

export function formatElementMass(el: PeriodicElement, rounded: boolean): string {
  if (el.mass === null) return "—";
  if (rounded) {
    if (el.z === 17) return "35,5";
    return String(Math.round(el.mass));
  }
  return String(el.mass).replace(".", ",");
}

export function getElementCellColor(el: PeriodicElement): string {
  if (el.fSeries) return "#eeddfa";
  if (el.z === 1) return "#def6db";
  if (el.group18 < 3) return "#ffdfdb";
  if (el.group18 <= 12) return "#d8ecff";
  if (el.group18 === 18) return "#f7edbc";
  return "#d7f4df";
}

export function searchPeriodicElements(query: string): PeriodicElement[] {
  const v = query.trim().toLowerCase().replaceAll("йод", "иод");
  if (!v) return [];
  const hits = PERIODIC_ELEMENTS.filter(
    (el) =>
      el.symbol.toLowerCase().startsWith(v) ||
      el.nameRu.toLowerCase().startsWith(v) ||
      el.nameRu.toLowerCase().includes(v) ||
      String(el.z) === v
  );
  hits.sort((a, b) => {
    const aExact =
      a.symbol.toLowerCase() === v || String(a.z) === v || a.nameRu.toLowerCase() === v ? 1 : 0;
    const bExact =
      b.symbol.toLowerCase() === v || String(b.z) === v || b.nameRu.toLowerCase() === v ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    const aPrefix = a.nameRu.toLowerCase().startsWith(v) || a.symbol.toLowerCase().startsWith(v) ? 1 : 0;
    const bPrefix = b.nameRu.toLowerCase().startsWith(v) || b.symbol.toLowerCase().startsWith(v) ? 1 : 0;
    if (aPrefix !== bPrefix) return bPrefix - aPrefix;
    return a.z - b.z;
  });
  return hits;
}
