export interface CityOption {
  label: string;
  region: string;
  aliases?: string[];
}

export const TECH_CITIES: CityOption[] = [
  // California
  { label: 'San Francisco, CA', region: 'US · Bay Area', aliases: ['sf', 'bay area', 'silicon valley'] },
  { label: 'San Jose, CA', region: 'US · Bay Area', aliases: ['sj', 'silicon valley', 'bay area'] },
  { label: 'Palo Alto, CA', region: 'US · Bay Area', aliases: ['silicon valley', 'bay area'] },
  { label: 'Mountain View, CA', region: 'US · Bay Area', aliases: ['mv', 'silicon valley', 'bay area'] },
  { label: 'Menlo Park, CA', region: 'US · Bay Area', aliases: ['silicon valley', 'bay area'] },
  { label: 'Sunnyvale, CA', region: 'US · Bay Area', aliases: ['silicon valley', 'bay area'] },
  { label: 'Santa Clara, CA', region: 'US · Bay Area', aliases: ['silicon valley', 'bay area'] },
  { label: 'Cupertino, CA', region: 'US · Bay Area', aliases: ['silicon valley', 'bay area'] },
  { label: 'Redwood City, CA', region: 'US · Bay Area', aliases: ['rwc', 'bay area'] },
  { label: 'San Mateo, CA', region: 'US · Bay Area', aliases: ['bay area'] },
  { label: 'Oakland, CA', region: 'US · Bay Area', aliases: ['east bay', 'bay area'] },
  { label: 'Berkeley, CA', region: 'US · Bay Area', aliases: ['east bay', 'bay area'] },
  { label: 'South San Francisco, CA', region: 'US · Bay Area', aliases: ['ssf', 'bay area'] },
  { label: 'Fremont, CA', region: 'US · Bay Area', aliases: ['east bay', 'bay area'] },
  { label: 'Los Angeles, CA', region: 'US · Southern California', aliases: ['la', 'socal', 'silicon beach'] },
  { label: 'Santa Monica, CA', region: 'US · Southern California', aliases: ['la', 'silicon beach'] },
  { label: 'Culver City, CA', region: 'US · Southern California', aliases: ['la', 'silicon beach'] },
  { label: 'Pasadena, CA', region: 'US · Southern California', aliases: ['la'] },
  { label: 'Irvine, CA', region: 'US · Orange County', aliases: ['oc', 'socal'] },
  { label: 'San Diego, CA', region: 'US · Southern California', aliases: ['sd', 'socal'] },
  { label: 'Sacramento, CA', region: 'US · California', aliases: ['sac'] },
  { label: 'Santa Barbara, CA', region: 'US · California', aliases: ['sb'] },

  // Pacific Northwest
  { label: 'Seattle, WA', region: 'US · Pacific Northwest', aliases: ['sea', 'pnw'] },
  { label: 'Bellevue, WA', region: 'US · Seattle Metro', aliases: ['eastside', 'pnw'] },
  { label: 'Redmond, WA', region: 'US · Seattle Metro', aliases: ['eastside', 'pnw'] },
  { label: 'Kirkland, WA', region: 'US · Seattle Metro', aliases: ['eastside', 'pnw'] },
  { label: 'Tacoma, WA', region: 'US · Washington' },
  { label: 'Portland, OR', region: 'US · Pacific Northwest', aliases: ['pdx', 'pnw'] },

  // Northeast
  { label: 'New York, NY', region: 'US · Tri-State', aliases: ['nyc', 'manhattan', 'brooklyn', 'new york city'] },
  { label: 'Brooklyn, NY', region: 'US · New York Metro', aliases: ['nyc', 'bk'] },
  { label: 'Jersey City, NJ', region: 'US · New York Metro', aliases: ['jc', 'nyc'] },
  { label: 'Hoboken, NJ', region: 'US · New York Metro', aliases: ['nyc'] },
  { label: 'Boston, MA', region: 'US · New England', aliases: ['bos', 'massachusetts'] },
  { label: 'Cambridge, MA', region: 'US · Boston Metro', aliases: ['bos', 'kendall'] },
  { label: 'Somerville, MA', region: 'US · Boston Metro', aliases: ['bos'] },
  { label: 'Waltham, MA', region: 'US · Boston Metro', aliases: ['bos'] },
  { label: 'Philadelphia, PA', region: 'US · Mid-Atlantic', aliases: ['philly', 'phl'] },
  { label: 'Pittsburgh, PA', region: 'US · Pennsylvania', aliases: ['pgh', 'pitt'] },
  { label: 'Washington, DC', region: 'US · DMV Metro', aliases: ['dc', 'dmv'] },
  { label: 'Arlington, VA', region: 'US · DMV Metro', aliases: ['nova', 'dc', 'dmv'] },
  { label: 'McLean, VA', region: 'US · DMV Metro', aliases: ['nova', 'tysons', 'dc'] },
  { label: 'Reston, VA', region: 'US · DMV Metro', aliases: ['nova', 'dc'] },
  { label: 'Bethesda, MD', region: 'US · DMV Metro', aliases: ['dc', 'dmv'] },
  { label: 'Baltimore, MD', region: 'US · Maryland', aliases: ['bmore'] },
  { label: 'Stamford, CT', region: 'US · Tri-State' },
  { label: 'New Haven, CT', region: 'US · Connecticut' },
  { label: 'Providence, RI', region: 'US · New England' },

  // Texas & South
  { label: 'Austin, TX', region: 'US · Texas', aliases: ['atx', 'silicon hills'] },
  { label: 'Dallas, TX', region: 'US · DFW Metro', aliases: ['dfw'] },
  { label: 'Plano, TX', region: 'US · DFW Metro', aliases: ['dfw'] },
  { label: 'Fort Worth, TX', region: 'US · DFW Metro', aliases: ['dfw'] },
  { label: 'Houston, TX', region: 'US · Texas', aliases: ['htx'] },
  { label: 'San Antonio, TX', region: 'US · Texas', aliases: ['satx'] },
  { label: 'Atlanta, GA', region: 'US · Southeast', aliases: ['atl'] },
  { label: 'Alpharetta, GA', region: 'US · Atlanta Metro', aliases: ['atl'] },
  { label: 'Raleigh, NC', region: 'US · Research Triangle', aliases: ['rtp', 'rdu'] },
  { label: 'Durham, NC', region: 'US · Research Triangle', aliases: ['rtp', 'rdu'] },
  { label: 'Charlotte, NC', region: 'US · North Carolina', aliases: ['clt'] },
  { label: 'Miami, FL', region: 'US · South Florida', aliases: ['mia'] },
  { label: 'Fort Lauderdale, FL', region: 'US · South Florida' },
  { label: 'Tampa, FL', region: 'US · Florida' },
  { label: 'Orlando, FL', region: 'US · Florida' },
  { label: 'Nashville, TN', region: 'US · Tennessee', aliases: ['bna'] },
  { label: 'Richmond, VA', region: 'US · Virginia', aliases: ['rva'] },
  { label: 'New Orleans, LA', region: 'US · Louisiana', aliases: ['nola'] },

  // Midwest
  { label: 'Chicago, IL', region: 'US · Midwest', aliases: ['chi', 'chicagoland'] },
  { label: 'Evanston, IL', region: 'US · Chicago Metro' },
  { label: 'Naperville, IL', region: 'US · Chicago Metro' },
  { label: 'Minneapolis, MN', region: 'US · Twin Cities', aliases: ['msp', 'twin cities'] },
  { label: 'Detroit, MI', region: 'US · Michigan', aliases: ['dtw'] },
  { label: 'Ann Arbor, MI', region: 'US · Michigan', aliases: ['a2'] },
  { label: 'Columbus, OH', region: 'US · Ohio', aliases: ['cmh'] },
  { label: 'Cleveland, OH', region: 'US · Ohio', aliases: ['cle'] },
  { label: 'Cincinnati, OH', region: 'US · Ohio', aliases: ['cvg'] },
  { label: 'Indianapolis, IN', region: 'US · Indiana', aliases: ['indy'] },
  { label: 'Madison, WI', region: 'US · Wisconsin' },
  { label: 'Milwaukee, WI', region: 'US · Wisconsin', aliases: ['mke'] },
  { label: 'Kansas City, MO', region: 'US · Missouri', aliases: ['kc'] },
  { label: 'St. Louis, MO', region: 'US · Missouri', aliases: ['stl'] },

  // Mountain & Southwest
  { label: 'Denver, CO', region: 'US · Front Range', aliases: ['den'] },
  { label: 'Boulder, CO', region: 'US · Front Range' },
  { label: 'Salt Lake City, UT', region: 'US · Silicon Slopes', aliases: ['slc', 'silicon slopes'] },
  { label: 'Lehi, UT', region: 'US · Silicon Slopes', aliases: ['silicon slopes'] },
  { label: 'Phoenix, AZ', region: 'US · Arizona', aliases: ['phx'] },
  { label: 'Scottsdale, AZ', region: 'US · Phoenix Metro', aliases: ['phx'] },
  { label: 'Tempe, AZ', region: 'US · Phoenix Metro', aliases: ['phx'] },
  { label: 'Las Vegas, NV', region: 'US · Nevada', aliases: ['vegas', 'lv'] },
  { label: 'Reno, NV', region: 'US · Nevada' },
  { label: 'Boise, ID', region: 'US · Idaho' },
  { label: 'Albuquerque, NM', region: 'US · New Mexico', aliases: ['abq'] },

  // Canada
  { label: 'Toronto, ON', region: 'Canada · Ontario', aliases: ['gta', 'yyz'] },
  { label: 'Waterloo, ON', region: 'Canada · Ontario', aliases: ['kitchener'] },
  { label: 'Ottawa, ON', region: 'Canada · Ontario' },
  { label: 'Vancouver, BC', region: 'Canada · British Columbia', aliases: ['yvr'] },
  { label: 'Montreal, QC', region: 'Canada · Quebec', aliases: ['yul'] },
  { label: 'Calgary, AB', region: 'Canada · Alberta' },

  // Europe & UK
  { label: 'London, UK', region: 'United Kingdom', aliases: ['ldn', 'england'] },
  { label: 'Cambridge, UK', region: 'United Kingdom' },
  { label: 'Oxford, UK', region: 'United Kingdom' },
  { label: 'Manchester, UK', region: 'United Kingdom' },
  { label: 'Edinburgh, UK', region: 'United Kingdom · Scotland' },
  { label: 'Dublin, Ireland', region: 'Ireland', aliases: ['dub'] },
  { label: 'Berlin, Germany', region: 'Germany', aliases: ['ber'] },
  { label: 'Munich, Germany', region: 'Germany', aliases: ['münchen', 'muc'] },
  { label: 'Hamburg, Germany', region: 'Germany' },
  { label: 'Frankfurt, Germany', region: 'Germany' },
  { label: 'Amsterdam, Netherlands', region: 'Netherlands', aliases: ['ams'] },
  { label: 'Paris, France', region: 'France', aliases: ['par'] },
  { label: 'Zurich, Switzerland', region: 'Switzerland', aliases: ['zürich', 'zrh'] },
  { label: 'Geneva, Switzerland', region: 'Switzerland' },
  { label: 'Stockholm, Sweden', region: 'Sweden' },
  { label: 'Copenhagen, Denmark', region: 'Denmark' },
  { label: 'Barcelona, Spain', region: 'Spain', aliases: ['bcn'] },
  { label: 'Madrid, Spain', region: 'Spain' },
  { label: 'Lisbon, Portugal', region: 'Portugal' },
  { label: 'Warsaw, Poland', region: 'Poland' },
  { label: 'Krakow, Poland', region: 'Poland' },
  { label: 'Milan, Italy', region: 'Italy' },
  { label: 'Vienna, Austria', region: 'Austria' },
  { label: 'Helsinki, Finland', region: 'Finland' },

  // Asia-Pacific & Middle East
  { label: 'Singapore', region: 'Singapore', aliases: ['sg'] },
  { label: 'Tokyo, Japan', region: 'Japan', aliases: ['tyo'] },
  { label: 'Seoul, South Korea', region: 'South Korea' },
  { label: 'Bengaluru, India', region: 'India', aliases: ['bangalore', 'blr'] },
  { label: 'Hyderabad, India', region: 'India', aliases: ['hyd'] },
  { label: 'Mumbai, India', region: 'India', aliases: ['bom'] },
  { label: 'Delhi NCR, India', region: 'India', aliases: ['gurgaon', 'noida', 'new delhi'] },
  { label: 'Pune, India', region: 'India' },
  { label: 'Sydney, Australia', region: 'Australia', aliases: ['syd'] },
  { label: 'Melbourne, Australia', region: 'Australia', aliases: ['mel'] },
  { label: 'Tel Aviv, Israel', region: 'Israel', aliases: ['tlv'] },
  { label: 'Dubai, UAE', region: 'UAE', aliases: ['dxb'] },
  { label: 'Hong Kong', region: 'Hong Kong', aliases: ['hk'] },
  { label: 'Taipei, Taiwan', region: 'Taiwan' },
];

export function searchCities(query: string, exclude: string[] = [], limit = 8): CityOption[] {
  const excludedSet = new Set(exclude.map((e) => e.trim().toLowerCase()));
  const q = query.trim().toLowerCase();

  const available = TECH_CITIES.filter((c) => !excludedSet.has(c.label.toLowerCase()));
  if (!q) {
    return available.slice(0, limit);
  }

  const scored: Array<{ city: CityOption; score: number }> = [];
  for (const city of available) {
    const labelLower = city.label.toLowerCase();
    const regionLower = city.region.toLowerCase();
    const aliases = city.aliases || [];

    let score = 0;
    if (labelLower.startsWith(q)) {
      score = 100;
    } else if (aliases.some((a) => a === q)) {
      score = 95;
    } else if (aliases.some((a) => a.startsWith(q))) {
      score = 85;
    } else if (labelLower.split(/[\s,]+/).some((part) => part.startsWith(q))) {
      score = 75;
    } else if (labelLower.includes(q)) {
      score = 60;
    } else if (regionLower.includes(q) || aliases.some((a) => a.includes(q))) {
      score = 45;
    }

    if (score > 0) {
      scored.push({ city, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.city.label.localeCompare(b.city.label));
  return scored.slice(0, limit).map((s) => s.city);
}
