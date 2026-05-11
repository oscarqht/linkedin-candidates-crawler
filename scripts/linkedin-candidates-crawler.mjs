import fs from "node:fs/promises";

const RESULT_PAGE_SIZE = 25;
const WINDOW_SIZE = 5;

function pad(value) {
  return String(value).padStart(2, "0");
}

function timestampForFile(date = new Date()) {
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
  ].join("");
}

function defaultOutputDir() {
  const home = globalThis.nodeRepl?.homeDir;
  if (!home) {
    throw new Error("outputDir is required when nodeRepl.homeDir is unavailable");
  }
  return `${home}/Downloads`;
}

function unquote(value) {
  if (value == null) return "";
  const text = String(value).trim();
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text);
    } catch {
      return text.slice(1, -1);
    }
  }
  return text;
}

function clean(value) {
  return unquote(value)
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();
}

function valueFromSnapshotLine(raw) {
  const line = raw.trim();
  let match;
  if ((match = line.match(/^- generic(?:\s+"([\s\S]*)")?\s*:?\s*([\s\S]*)$/))) {
    return { type: "generic", value: clean(match[1] != null ? match[1] : match[2]) };
  }
  if ((match = line.match(/^- text:\s*([\s\S]*)$/))) return { type: "text", value: clean(match[1]) };
  if ((match = line.match(/^- emphasis:\s*([\s\S]*)$/))) return { type: "emphasis", value: clean(match[1]) };
  if ((match = line.match(/^- time:\s*([\s\S]*)$/))) return { type: "time", value: clean(match[1]) };
  if ((match = line.match(/^- listitem:\s*([\s\S]*)$/))) return { type: "listitem", value: clean(match[1]) };
  if ((match = line.match(/^- paragraph:\s*([\s\S]*)$/))) return { type: "paragraph", value: clean(match[1]) };
  if ((match = line.match(/^- button\s+"([\s\S]+?)"(?::|$)/))) return { type: "button", value: clean(match[1]) };
  if ((match = line.match(/^- link\s+"([\s\S]+?)"(?::|$)/))) return { type: "link", value: clean(match[1]) };
  return null;
}

function tokensFromBlock(block) {
  const tokens = [];
  for (const raw of block.split("\n")) {
    const token = valueFromSnapshotLine(raw);
    if (token?.value) tokens.push(token);
  }
  return tokens;
}

function indexOfValue(tokens, value, from = 0) {
  return tokens.findIndex((token, index) => index >= from && token.value === value);
}

function isSection(value) {
  return ["Experience", "Profile experience", "Education", "Profile education", "Skills Match", "Interest"].includes(value);
}

function stripNoise(tokens, name) {
  return tokens.filter((token) => {
    const value = token.value;
    if (!value || value === "·" || value === "," || value === "+") return false;
    if (name && (value === name || value === `Select ${name}` || value === `${name} is open to work`)) return false;
    if (value === "Enhanced by resume") return false;
    if (value === "Hide" || value === "Save to pipeline" || value === "Save to pipeline Select pipeline stage to save to" || value === "Save to project") return false;
    if (/^Show all \(\d+\)( skills)?$/.test(value)) return false;
    if (value.startsWith("Show all Profile experience items")) return false;
    if (value.startsWith("Enter for more details on")) return false;
    if (value.startsWith("More actions for ") || value.startsWith("Message ") || value.startsWith("Hide 1 candidate")) return false;
    if (/^Save .+ to a project$/.test(value)) return false;
    if (/^Profile .* row decorations$/.test(value)) return false;
    return true;
  });
}

function isDateToken(token) {
  return (
    token.type === "time" ||
    /^\d{4}$/.test(token.value) ||
    /^[-–]$/.test(token.value) ||
    /^[-–]\s*(Present|\d{4})$/.test(token.value) ||
    /^Present$/.test(token.value)
  );
}

function normalizeDateRange(parts) {
  return parts.join(" ").replace(/\s*[–-]\s*/g, " - ").replace(/\s+/g, " ").trim();
}

function isExperienceStart(tokens, index) {
  const token = tokens[index];
  if (!token?.value || isDateToken(token)) return false;
  const value = token.value;
  if (token.type === "emphasis") return true;
  if (/\bat\b/.test(value) && tokens.slice(index, Math.min(tokens.length, index + 7)).some(isDateToken)) return true;
  if (
    value.length <= 28 &&
    /^(Senior|Lead|Principal|Staff|Junior|Assistant|Associate|Software|Application|Data|Web|Mobile|Frontend|Backend|Full Stack|Cloud|DevOps|Solution|Technical|Technology|Project|Product|Engineering|System|Systems|Platform)$/i.test(value) &&
    tokens[index + 1]?.type === "emphasis" &&
    tokens.slice(index, Math.min(tokens.length, index + 7)).some(isDateToken)
  ) {
    return true;
  }
  return false;
}

function parseEntries(tokens, mode) {
  tokens = stripNoise(tokens, "").filter((token) => !isSection(token.value));
  const lines = [];
  let index = 0;

  while (index < tokens.length) {
    if (!tokens[index]?.value) {
      index += 1;
      continue;
    }
    if (tokens[index].type === "listitem") {
      lines.push(tokens[index].value);
      index += 1;
      continue;
    }
    if (mode === "experience" && !isExperienceStart(tokens, index) && !isDateToken(tokens[index])) {
      lines.push(tokens[index].value);
      index += 1;
      continue;
    }

    const titleParts = [];
    while (index < tokens.length && !isDateToken(tokens[index])) {
      if (tokens[index].value !== "·") titleParts.push(tokens[index].value);
      index += 1;
    }

    const dateParts = [];
    while (index < tokens.length && isDateToken(tokens[index])) {
      dateParts.push(tokens[index].value);
      index += 1;
    }

    const title = titleParts.join(" ").replace(/\s+/g, " ").replace(/\s+([,.;:])/g, "$1").trim();
    const dates = normalizeDateRange(dateParts);
    if (title && dates) lines.push(`${title} ${dates}`);
    else if (title) lines.push(title);
    else if (dates) lines.push(dates);
  }

  return lines.filter(Boolean);
}

function firstSectionIndexAfter(tokens, start, indexes) {
  const candidates = indexes.filter((index) => index > start);
  return candidates.length ? Math.min(...candidates) : tokens.length;
}

function parseCard(block, pageNumber) {
  const name = block.match(/checkbox \"Select ([^\"]+)\"/)?.[1]?.trim() || "";
  const profileUrl = block.match(/link \"[^\"]+\"\:[\s\S]*?- \/url: (https:\/\/www\.linkedin\.com\/talent\/profile\/[^\s]+)/)?.[1]?.trim() || "";
  const tokens = tokensFromBlock(block);

  const linkIndex = tokens.findIndex((token) => token.type === "link" && token.value === name);
  const experienceIndex = indexOfValue(tokens, "Experience", Math.max(0, linkIndex));
  const educationIndex = indexOfValue(tokens, "Education", experienceIndex + 1);
  const skillsIndex = indexOfValue(tokens, "Skills Match", Math.max(experienceIndex, educationIndex) + 1);
  const interestIndex = indexOfValue(tokens, "Interest", Math.max(skillsIndex, educationIndex, experienceIndex) + 1);

  const headerEnd = experienceIndex > 0 ? experienceIndex : firstSectionIndexAfter(tokens, linkIndex, [educationIndex, skillsIndex, interestIndex]);
  const headerValues = stripNoise(tokens.slice(linkIndex + 1, headerEnd), name)
    .filter((token) => !["link", "button"].includes(token.type))
    .map((token) => token.value)
    .filter((value) => value && !value.startsWith("Profile "));

  let headline = "";
  let location = "";
  let industry = "";
  const industryIndex = headerValues.findIndex((value) => value.startsWith("·"));
  if (industryIndex >= 0) {
    industry = headerValues[industryIndex].replace(/^·\s*/, "");
    location = headerValues[industryIndex - 1] || "";
    headline = headerValues.slice(0, Math.max(0, industryIndex - 1)).join(" ");
  } else {
    headline = headerValues[0] || "";
    location = headerValues[1] || "";
  }

  const profileExperienceIndex = indexOfValue(tokens, "Profile experience", experienceIndex + 1);
  const experienceTokens = stripNoise(
    experienceIndex >= 0
      ? tokens.slice(
          (profileExperienceIndex >= 0 ? profileExperienceIndex : experienceIndex) + 1,
          firstSectionIndexAfter(tokens, experienceIndex, [educationIndex, skillsIndex, interestIndex]),
        )
      : [],
    name,
  );

  const profileEducationIndex = indexOfValue(tokens, "Profile education", educationIndex + 1);
  const educationTokens = stripNoise(
    educationIndex >= 0
      ? tokens.slice(
          (profileEducationIndex >= 0 ? profileEducationIndex : educationIndex) + 1,
          firstSectionIndexAfter(tokens, educationIndex, [skillsIndex, interestIndex]),
        )
      : [],
    name,
  );

  const skillsTokens = (skillsIndex >= 0 ? stripNoise(tokens.slice(skillsIndex + 1, interestIndex > 0 ? interestIndex : tokens.length), name) : []).filter(
    (token) => !isSection(token.value),
  );
  const interestTokens = (interestIndex >= 0 ? stripNoise(tokens.slice(interestIndex + 1), name) : []).filter((token) => !isSection(token.value));

  const experienceSummary = [];
  const experienceRest = [];
  for (const token of experienceTokens) {
    if (/experience\s*·?$/.test(token.value) || /years? of .*experience/.test(token.value)) {
      experienceSummary.push(token.value.replace(/\s*·$/, ""));
    } else {
      experienceRest.push(token);
    }
  }

  return {
    page: pageNumber,
    name,
    profileUrl,
    headline: headline.trim(),
    location: location.trim(),
    industry: industry.trim(),
    experience: [...experienceSummary, ...parseEntries(experienceRest, "experience")],
    education: parseEntries(educationTokens, "education"),
    skills: skillsTokens.map((token) => token.value).filter((value, index, array) => value && array.indexOf(value) === index),
    interest: interestTokens.map((token) => token.value).filter((value, index, array) => value && array.indexOf(value) === index),
  };
}

function parseCardsFromSnapshot(snapshot, pageNumber) {
  const matches = [...snapshot.matchAll(/\n\s+- checkbox \"Select ([^\"]+)\"/g)].filter((match) => !/^all\s+\d+\s+profiles$/i.test(match[1]));
  const cards = [];
  for (let index = 0; index < matches.length; index += 1) {
    const start = matches[index].index;
    const end = index + 1 < matches.length ? matches[index + 1].index : snapshot.length;
    cards.push(parseCard(snapshot.slice(start, end), pageNumber));
  }
  return cards;
}

async function ensureTab() {
  if (!globalThis.browser) {
    throw new Error("Chrome browser runtime is not initialized. Load chrome:Chrome and run browser-client setup first.");
  }
  if (!globalThis.tab) {
    globalThis.tab = await globalThis.browser.tabs.new();
  }
  try {
    await globalThis.tab.url();
  } catch {
    globalThis.tab = await globalThis.browser.tabs.new();
  }
  return globalThis.tab;
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function crawlOffset(tab, sourceUrl, start) {
  const url = new URL(sourceUrl);
  url.searchParams.set("start", String(start));
  await tab.goto(url.toString());
  await tab.playwright.waitForLoadState({ state: "domcontentloaded", timeoutMs: 45000 });
  await tab.playwright.waitForLoadState({ state: "networkidle", timeoutMs: 2500 }).catch(() => {});

  let snapshot = "";
  let cards = [];
  let range = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    snapshot = await tab.playwright.domSnapshot();
    cards = parseCardsFromSnapshot(snapshot, Math.floor(start / RESULT_PAGE_SIZE) + 1);
    range = snapshot.match(/Showing results ([^\n]+)/)?.[1]?.trim() || null;
    const rangeBounds = parseResultRange(range);
    const expectedVisibleCards = rangeBounds ? Math.min(WINDOW_SIZE, Math.max(0, rangeBounds.end - start)) : WINDOW_SIZE;
    if (cards.length >= expectedVisibleCards && range) break;
    if (attempt >= 2) {
      await tab.cua.drag({ path: [{ x: 1434, y: 120 }, { x: 1434, y: 240 + attempt * 35 }] }).catch(() => {});
    }
    await delay(500);
  }

  return {
    start,
    range,
    rangeBounds: parseResultRange(range),
    hasNextPage: hasNextPage(snapshot),
    rawCount: cards.length,
    cards: cards.slice(0, WINDOW_SIZE),
  };
}

function parseResultRange(range) {
  if (!range) return null;
  const match = range.match(/([\d,]+)\s+to\s+([\d,]+)/i);
  if (!match) return null;
  return {
    start: Number(match[1].replace(/,/g, "")),
    end: Number(match[2].replace(/,/g, "")),
  };
}

function hasNextPage(snapshot) {
  return /Go to next page\s+\d+/.test(snapshot);
}

function section(title, lines) {
  if (!lines?.length) return "";
  return `#### ${title}\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\n`;
}

function cardMarkdown(card) {
  let markdown = `### ${card.rank}. ${card.name}\n\n`;
  markdown += `- Result page: ${card.page}\n`;
  if (card.profileUrl) markdown += `- Profile: ${card.profileUrl}\n`;
  if (card.headline) markdown += `- Headline: ${card.headline}\n`;
  if (card.location) markdown += `- Location: ${card.location}\n`;
  if (card.industry) markdown += `- Industry: ${card.industry}\n`;
  markdown += "\n";
  markdown += section("Experience", card.experience);
  markdown += section("Education", card.education);
  markdown += section("Skills Match", card.skills);
  markdown += section("Interest", card.interest);
  return markdown;
}

function buildMarkdown({ sourceUrl, requestedPages, crawledPages, maxRank, rankedCards, crawledAt }) {
  let markdown = "# LinkedIn Recruiter Candidate Crawl\n\n";
  markdown += `Source URL: ${sourceUrl}\n\n`;
  markdown += `Crawled: ${crawledAt.toISOString()}\n\n`;
  markdown += `Scope: up to ${requestedPages} LinkedIn Recruiter result page${requestedPages === 1 ? "" : "s"}; crawled ${crawledPages} page${crawledPages === 1 ? "" : "s"} through result rank ${maxRank}. The export keeps each candidate card in page-like sections: header, Experience, Education, Skills Match, and Interest. No candidate profile pages were opened.\n\n`;

  for (let page = 1; page <= crawledPages; page += 1) {
    markdown += `## Page ${page}\n\n`;
    const firstRank = (page - 1) * RESULT_PAGE_SIZE + 1;
    const lastRank = Math.min(page * RESULT_PAGE_SIZE, maxRank);
    for (let rank = firstRank; rank <= lastRank; rank += 1) {
      const card = rankedCards.get(rank);
      if (card) markdown += cardMarkdown(card);
    }
  }
  return markdown;
}

export async function crawlLinkedInCandidates({ sourceUrl, pages = 5, outputDir = defaultOutputDir() }) {
  if (!sourceUrl) throw new Error("sourceUrl is required");
  if (!Number.isInteger(pages) || pages < 1) throw new Error("pages must be a positive integer");

  const tab = await ensureTab();
  const rankedCards = new Map();
  const audit = [];
  const requestedMaxRank = pages * RESULT_PAGE_SIZE;
  let discoveredLastRank = null;

  for (let start = 0; start <= requestedMaxRank - WINDOW_SIZE; start += WINDOW_SIZE) {
    if (discoveredLastRank != null && start >= discoveredLastRank) break;

    const result = await crawlOffset(tab, sourceUrl, start);
    audit.push({
      start: result.start,
      range: result.range,
      hasNextPage: result.hasNextPage,
      rawCount: result.rawCount,
      names: result.cards.map((card) => card.name),
    });

    if (result.rawCount === 0 && !result.range) {
      if (start === 0) {
        throw new Error("No candidate cards were found on the first result page. Check that the LinkedIn Recruiter page is accessible in Chrome.");
      }
      break;
    }

    if (result.rangeBounds && !result.hasNextPage) {
      discoveredLastRank = result.rangeBounds.end;
    }

    result.cards.forEach((card, index) => {
      const rank = start + index + 1;
      if (rank >= 1 && rank <= requestedMaxRank && (discoveredLastRank == null || rank <= discoveredLastRank)) {
        rankedCards.set(rank, {
          ...card,
          rank,
          page: Math.floor((rank - 1) / RESULT_PAGE_SIZE) + 1,
        });
      }
    });
  }

  const crawledAt = new Date();
  const maxCapturedRank = Math.max(0, ...rankedCards.keys());
  const effectiveMaxRank = discoveredLastRank ?? maxCapturedRank;
  const crawledPages = Math.max(1, Math.ceil(effectiveMaxRank / RESULT_PAGE_SIZE));
  const markdown = buildMarkdown({
    sourceUrl,
    requestedPages: pages,
    crawledPages,
    maxRank: effectiveMaxRank,
    rankedCards,
    crawledAt,
  });
  await fs.mkdir(outputDir, { recursive: true });
  const outputPath = `${outputDir.replace(/\/$/, "")}/linkedin-recruiter-candidates-${timestampForFile(crawledAt)}.md`;
  await fs.writeFile(outputPath, markdown, "utf8");

  const profileUrls = new Set([...rankedCards.values()].map((card) => card.profileUrl).filter(Boolean));
  return {
    outputPath,
    requestedPages: pages,
    crawledPages,
    capturedRankSlots: rankedCards.size,
    expectedRankSlots: effectiveMaxRank,
    uniqueProfileUrls: profileUrls.size,
    reachedEnd: discoveredLastRank != null,
    audit,
  };
}
