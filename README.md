# LinkedIn Candidates Crawler

A Codex skill for crawling LinkedIn Recruiter candidate search results from the user's logged-in Chrome session, saving the visible candidate cards as structured Markdown, and emailing the generated Markdown file to the current Gmail user.

The skill preserves the page-like card structure from LinkedIn Recruiter:

- candidate header fields
- Experience
- Education
- Skills Match
- Interest

It does not open individual candidate profile pages.

## What It Does

- Uses the Codex Chrome integration so LinkedIn Recruiter can be accessed through your authenticated Chrome session.
- Supports LinkedIn Recruiter result URLs like `/talent/search?...` and `/talent/hire/.../discover/recruiterSearch?...`.
- Crawls up to 5 result pages by default, or fewer when the search reaches the final page.
- Handles LinkedIn's virtualized result list by reading candidate cards in 5-result windows through the `start` query parameter.
- Saves Markdown to the output folder, defaulting to `~/Downloads`.
- Names the file as:

```text
linkedin-recruiter-candidates-<YYYYMMDD-HHmm>.md
```

- Sends an email to the authenticated Gmail account with:
  - subject: `LinkedIn Candidates from Codex`
  - the generated Markdown file attached

## Repository Layout

```text
.
├── SKILL.md
├── agents/
│   └── openai.yaml
└── scripts/
    └── linkedin-candidates-crawler.mjs
```

## Install In Codex

The easiest way is to ask Codex to install it for you. Send this message to Codex:

```text
Install the Codex skill from https://github.com/oscarqht/linkedin-candidates-crawler
```

After Codex finishes, start a new Codex session so the skill list refreshes.

### Manual Install

If you prefer using the terminal, clone this repository and copy it into your Codex skills folder:

```bash
git clone https://github.com/oscarqht/linkedin-candidates-crawler.git
mkdir -p ~/.codex/skills
cp -R linkedin-candidates-crawler ~/.codex/skills/crawl-linkedin-candidates
```

Alternatively, keep the repository in place and symlink it:

```bash
mkdir -p ~/.codex/skills
ln -s "$(pwd)/linkedin-candidates-crawler" ~/.codex/skills/crawl-linkedin-candidates
```

Restart Codex or start a new session so the skill list refreshes.

## Requirements

- Codex with skills enabled.
- Codex Chrome plugin installed and connected.
- A Chrome session logged into LinkedIn Recruiter/Talent.
- Gmail connector configured in Codex if you want the email delivery step to complete.

If Gmail is unavailable, the skill still saves the Markdown file and reports that email delivery could not be completed.

## Usage

Ask Codex to use the skill with a LinkedIn Recruiter search URL:

```text
Use $crawl-linkedin-candidates to crawl this LinkedIn Recruiter search URL and send me the Markdown export:
https://www.linkedin.com/talent/hire/.../discover/recruiterSearch?...&start=0
```

It also supports global Talent search URLs:

```text
Use $crawl-linkedin-candidates to crawl this LinkedIn Talent search URL and send me the Markdown export:
https://www.linkedin.com/talent/search?...&start=0
```

Optional parameters you can specify:

- `pages`: maximum pages to crawl. Default is `5`.
- `outputDir`: folder to save the Markdown file. Default is `~/Downloads`.

Example:

```text
Use $crawl-linkedin-candidates to crawl this URL, up to 2 pages, and save the Markdown in ~/Downloads/linkedin-exports:
<LinkedIn Recruiter URL>
```

## Output

The Markdown starts with crawl metadata and then candidate pages:

```markdown
## Page 1

### 1. Aiden Lee

- Result page: 1
- Profile: https://www.linkedin.com/talent/profile/...
- Headline: Developer at Barclays
- Location: Singapore
- Industry: Financial Services

#### Experience

- 2+ years of Developer experience
- Developer at Barclays 2022 - 2025
- Algorithmic Trading Platform and Strategy

#### Education

- 한림대학교(Hallym University), Bachelor's degree
```

The Markdown intentionally omits `Summary` and `Offset Audit` sections.

## Safety Notes

- The crawler reads visible candidate cards only.
- It does not message candidates, save candidates, change pipelines, or modify LinkedIn data.
- If LinkedIn shows a login, CAPTCHA, permission prompt, or blocking interstitial, Codex should stop and hand control back to the user.
