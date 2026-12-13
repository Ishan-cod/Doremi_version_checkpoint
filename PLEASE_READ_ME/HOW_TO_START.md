## COMMAND - 1
```bash
cd Doremi
pnpm install
cp .env.example .env.local
```


## ADD ALL THE DETAILS, API keys in the ENV file

## IMPORTANT FOLDER
model/index.ts

the above folder have all the models - uncomment the model you wanna use and all the subagent and the root agent will use that model


## Run locally

Start the eve terminal chat:

```bash
pnpm dev
```

Or run the equivalent command:

```bash
pnpm dev:eve
```

To run the web app and the eve service together with the Vercel development server:

```bash
pnpm dev:all
```


```bash
ollama pull qwen2.5:7b
ollama serve
```