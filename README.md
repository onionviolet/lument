# Lumen

Lumen is an AI-driven learning tool that runs on your own computer. Give an agent like Claude or Codex your notes or a textbook passage, and it can turn them into flashcards, quizzes and lessons you study in the app.

Quiz questions written by AI come in as drafts, so you can check the answers against the source first. Once they're in, you can study offline with no account and no AI running. You can also skip the AI and make your own cards.

The name was inspired by "luminate."

![The lesson reader with a pinned word card for 学习 showing pinyin and meaning](docs/assets/lesson-reader.png)

## How it started

In July 2026 I was studying for Security+ and had a script that turned a text file of questions into a quiz page. A few days later an AI wrote me 21 EMT questions in a format it made up, and none of my tools could read them. So I made [itembank](https://github.com/onionviolet/itembank), which gave questions one format and checked them for mistakes.

Itembank kept growing, but I wanted flashcards, reading and quizzes in one place, kind of like Quizlet and Albert together. In October I started over with Lumen. Since then I've added things as my classes needed them, like hovering a Chinese word to see its pinyin and meaning.

Coding agents wrote a lot of the code. I decide what it should do.

## Run it

You need Node 22.18 or newer.

```sh
git clone https://github.com/onionviolet/lument.git lumen
cd lumen
npm ci
npm run dev
```

Then open http://127.0.0.1:5173/. Use that exact address, because your study data is saved to it. The [setup guide](docs/GUIDE.md) covers the desktop app and connecting an agent.

## Still rough

It's just me working on this, so there's no hosted version or sync. Back up your stuff. The EMT material hasn't been checked by a clinician.

[MIT license](LICENSE). The Chinese dictionary is CC-CEDICT (CC BY-SA 4.0).
