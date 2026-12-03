# Sentinela — anti-fraud agent for card purchases

**Sicredi Challenge · IBM SkillsBuild AI Experiential Learning Lab · team Loucurada pela IDE II**

> [!NOTE]
> **Academic prototype, not an official Sicredi product.** Sentinela was built by students for the
> IBM SkillsBuild AI Lab challenge proposed by Sicredi. It is not affiliated with, endorsed by or
> used by Sicredi or IBM. The app screens imitate a bank app only to demonstrate the flow; they
> are not a real service and never ask for passwords or card data. All data is synthetic.
> "Sicredi", "IBM", "watsonx" and "Granite" are trademarks of their respective owners.

Sentinela follows every card purchase from start to finish:

1. **Decides on the spot.** It computes 9 warning signals and a 0–100 risk score with a logistic
   regression. In about 1.5 ms, it approves, asks the member to confirm, or blocks.
2. **Audits in parallel with AI.** An agent on **IBM watsonx.ai** (IBM Granite) investigates the
   same purchase with 5 tools and gives a second opinion, without changing or delaying the decision.
3. **Talks to the member.** In the app, the member gets a "Was it you?" alert written by Granite,
   answers with one tap, disputes purchases and asks questions in a chat.
4. **Keeps people in control.** The branch auditor reviews the queue and can block; the branch
   manager measures how accurate the model is; headquarters compares the branches.
5. **Learns from feedback.** Every member answer becomes a label stored for retraining.

A **member** (*associado*) is a Sicredi customer who is also a co-owner of the cooperative. The
app screens and texts are in Brazilian Portuguese.

![Member journey: home screen, suspicious purchase, "Was it you?" alert and blocked purchase](docs/imagens/telas/jornada-associado.png)

## Results in March 2025

The model was trained on January and February and tested on March, a month it never saw.

| Indicator | Sentinela |
| --- | --- |
| Frauds blocked | **54 of 54** |
| Legitimate purchases blocked | **0** |
| Confirmation requests | 159 (1.2% of purchases) |
| Value of fraudulent purchases stopped | R$ 13,490.70 (R$ 13,331.70 net, after R$ 1.00 per confirmation) |
| Decision time | about 1.5 ms |

> **Limits.** The model was trained on only 92 frauds. The dataset is 100% synthetic and highly
> separable: that is why the model gets everything right in March, not because it is exceptional.
> With real data, the numbers would be lower. Details in [Limits and next steps](#13-limits-and-next-steps).

## See it working

| Branch queue and purchase panel (auditor) | Headquarters panel (all branches) |
| --- | --- |
| ![Branch queue with the purchase panel and the watsonx.ai audit](docs/imagens/telas/08-filial-fila.png) | ![Headquarters panel with the consolidated numbers and the branch comparison](docs/imagens/telas/11-matriz-painel.png) |

## Run it in 3 steps

Requirements: Python 3.14 and Node 22. Sicredi's synthetic data already ships in `data/`.

```bash
# 1. API (at the project root)
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt -r requirements-dev.txt
uvicorn src.api.app:app --port 8000                    # docs at http://localhost:8000/docs

# 2. Website (in another terminal)
cd web && npm install && npm run dev                   # http://localhost:3000

# 3. Open http://localhost:3000, pick a profile and click "Entrar" (Sign in)
```

IBM watsonx.ai is optional. To turn it on, copy `.env.example` to `.env` and fill in the
credentials (details in [section 10](#10-running-it-in-detail)). Without them, the audit and the
messages use a local mode and everything else works the same.

---

# Full manual

From the big picture to the details: what the system does, how the parts talk to each other,
each flow, the data, the machine learning model and how everything is tested.

1. [Overview](#1-overview)
2. [Architecture](#2-architecture)
3. [Flows](#3-flows)
4. [The areas of the website](#4-the-areas-of-the-website)
5. [The data](#5-the-data)
6. [Machine learning](#6-machine-learning)
7. [The AI audit](#7-the-ai-audit)
8. [API](#8-api)
9. [Privacy and security](#9-privacy-and-security)
10. [Running it in detail](#10-running-it-in-detail)
11. [Quality and tests](#11-quality-and-tests)
12. [How we used IBM Bob](#12-how-we-used-ibm-bob)
13. [Limits and next steps](#13-limits-and-next-steps)
14. [Documentation map](#14-documentation-map)

---

## 1. Overview

### The problem

Card fraud costs twice: in lost money and in the trust of the member, who is also frustrated when
a legitimate purchase is declined. The challenge asks us to **predict and intervene**: decide
before the purchase completes and act together with the member.

### Who uses Sentinela

```mermaid
flowchart LR
    ASS(["👤 Member<br/>makes the purchase, answers the alert,<br/>disputes and chats"])
    AUD(["🔎 Branch auditor<br/>reviews the branch queue<br/>and can block"])
    GER(["📊 Branch manager<br/>tracks model accuracy<br/>and the team"])
    MAT(["🏢 Headquarters<br/>compares branches and sees<br/>the model on the whole dataset"])
    S{{"Sentinela"}}
    ASS <--> S
    AUD <--> S
    GER <--> S
    MAT <--> S
```

Every profile signs in through the same simulated login screen and sees only what it needs:

![Sign-in screen with every profile: members, auditors, managers and headquarters](docs/imagens/telas/01-entrar.png)

### The full cycle of a purchase

```mermaid
flowchart TD
    C["🛒 Purchase"] --> D["⚡ Decision on the spot<br/>9 signals + 0–100 score"]
    D -->|approve| OK["✅ Approved"]
    D -->|ask for confirmation<br/>or block| AV["📱 'Was it you?' alert"]
    D -. in parallel .-> IA["🤖 Audit on watsonx.ai"]
    AV --> R{"Member's<br/>answer"}
    R -->|"it was me"| OK
    R -->|"it wasn't me"| BL["⛔ Blocked"]
    IA --> FILA["🔎 Branch queue"]
    BL --> FILA
    R --> ROT["🏷️ Label for retraining"]
    FILA --> PAIN["📊 Manager and headquarters"]
```

---

## 2. Architecture

Everything runs on the user's machine, with synthetic data. Only three things go out to IBM
watsonx.ai, always without identifiers: the audit of the decision, the wording of the member alert
and the chat answers.

### 2.1 Containers

```mermaid
flowchart TB
    PES["In the browser:<br/>👤 Member<br/>🔎 Auditor<br/>📊 Manager<br/>🏢 Headquarters"]
    AUT["💳 Card authorizer<br/>simulated"]

    subgraph Local["💻 On the machine (localhost)"]
        SITE["🖥️ Website · web/<br/>Next.js · port 3000"]
        API["⚙️ API · src/api/<br/>FastAPI · port 8000"]
        subgraph Compra["On every purchase"]
            NUC["⚡ Decision on the spot<br/>src/agente.py"]
            AUDI["🤖 AI audit<br/>src/auditoria/"]
            CAN["📱 Alert and chat<br/>src/associado/"]
        end
        REG["📋 Area rules<br/>src/aplicacao/<br/>src/dominio/"]
        subgraph Dados["Data"]
            MOD[("modelos/<br/>trained model")]
            MEM[("memory<br/>purchases, cards<br/>and alerts")]
            ROT[("data/<br/>labels for<br/>retraining")]
        end
    end

    WX["☁️ IBM watsonx.ai<br/>Granite"]

    PES --> SITE
    SITE -->|"HTTP + X-Sessao"| API
    AUT -->|"POST /api/analisar"| API
    API --> NUC
    NUC -->|"in the background"| AUDI
    NUC -->|"if it asks for confirmation<br/>or blocks"| CAN
    API --> REG
    NUC -->|reads| MOD
    REG -->|stores| MEM
    REG -->|appends| ROT
    AUDI -->|"no identifiers"| WX
    CAN -->|"no identifiers"| WX
```

Read it from top to bottom:

1. The four kinds of users use the **website**, and the website only talks to the **API**. The
   simulated card authorizer also sends purchases straight to the API.
2. On every purchase, the API **decides on the spot** with the trained model. In parallel, it
   requests the **AI audit** and the **member alert**, which Granite writes on watsonx.ai. Without
   credentials, the audit runs in local mode and the alert uses the fixed template.
3. The **area rules** (member, branch and headquarters) keep purchases, cards and alerts in
   memory, loaded from `data/` when the API starts, and append every member answer to the labels
   for retraining. These rules do not know where the data lives (section 2.2).

### 2.2 Ports and adapters (the rules do not depend on storage)

The member, branch and headquarters rules only know interfaces. Today storage is in memory; the
labels for retraining go to a file. Switching to a database (Issue #107, Postgres) means writing a
new adapter, without touching the rules.

```mermaid
flowchart LR
    subgraph Entrada["Entry"]
        R1["src/api/rotas_associado.py"]
        R2["src/api/rotas_filial.py"]
        R3["src/api/rotas_matriz.py"]
        SS["src/api/sessao.py"]
    end
    subgraph Nucleo["Rules (no FastAPI, no pandas)"]
        AP["src/aplicacao/<br/>use cases: member, branch,<br/>branch and headquarters metrics"]
        DO["src/dominio/<br/>entities, pure rules, labels"]
        PO["src/portas/repositorios.py<br/>interfaces (Protocol)"]
    end
    subgraph Saida["Adapters"]
        ME["memoria/<br/>dictionaries + lock"]
        AR["arquivo/rotulos.py<br/>data/rotulos_retreino.csv"]
        PG["postgres/<br/>future · #107"]
    end
    CO["src/composicao.py<br/>the only place that picks<br/>the adapters"]
    Entrada --> AP --> DO
    AP --> PO
    ME -.-> PO
    AR -.-> PO
    PG -.-> PO
    CO --> ME
    CO --> AR
```

An architecture test (`tests/test_dominio.py`) fails if anything in `src/dominio/` or
`src/portas/` imports FastAPI, pandas or an adapter.

### 2.3 Folder structure

```
AGENTS.md            IBM Bob's working rules
ESPECIFICACAO.md     contract: data, model, agent, API, audit, channel and the three areas
.bob/                Bob's custom mode (Sentinela Auditor)
src/
  preparar_dados.py  Sicredi CSV → parquet with the 16 allowed columns
  treinar_modelo.py  logistic regression (Jan–Feb) → modelos/sentinela.joblib
  agente.py          signals, score and decision; avaliar_agente.py checks March
  explicabilidade.py what drove the score (coefficient × standardized value)
  api/               FastAPI: app, session, member, branch and headquarters routes
  dominio/           entities and pure rules (status, balance, labels)
  aplicacao/         member, branch and metrics use cases
  portas/            repository interfaces
  adaptadores/       memory and label file; composicao.py wires everything
  auditoria/         auditor agent: tools, watsonx.ai, local mode, report
  associado/         alerts, Granite-written message and chat
  analisar_*.py      analysis scripts that write JSON to modelos/
  exportar_retreino.py  labels → data/retreino.parquet
web/
  app/               pages: entrar/, associado/, filial/, matriz/
  components/        components per area and comuns/ (shared)
  lib/               API client, types, texts, session, mocks
  styles/sicredi.scss  Sicredi visual identity
tests/               pytest; test_conformidade_*.py are the "done" bar
modelos/             trained model and analysis results (versioned)
docs/                architecture, decisions, evaluation, exploratory analysis, privacy, images
data/                Sicredi synthetic data (compressed CSV, data dictionary, parquet)
```

### 2.4 Technologies

| Layer | Technology | Used for |
| --- | --- | --- |
| Data and model | Python 3.14, pandas, scikit-learn | Preparing the dataset, training and evaluating the logistic regression |
| Generative AI | IBM watsonx.ai, IBM Granite (`ibm/granite-4-h-small`) | Audit with tools, member alert and chat |
| API | FastAPI, Uvicorn | Millisecond decisions, session and the routes of the three areas |
| Website | Next.js 16, React 19, IBM Carbon, Sicredi identity (Exo 2 and Nunito) | Member app (mobile) and the branch and headquarters areas (desktop) |
| Quality | pytest, Black, Ruff, Vitest, ESLint, TypeScript, GitHub Actions | Quality gate on every Pull Request |
| Development | IBM Bob | Planning, detailing and carrying out the Issues |

The choices are recorded in 17 architecture decisions ([docs/decisoes.md](docs/decisoes.md), in
Portuguese).

---

## 3. Flows

### 3.1 A suspicious purchase, from start to finish

```mermaid
sequenceDiagram
    actor A as Member
    participant S as Website
    participant API as API
    participant N as Core
    participant T as Audit (parallel)
    participant W as watsonx.ai
    participant C as Member channel
    actor F as Branch auditor

    A->>S: Simulate a purchase
    S->>API: POST /api/associado/compras
    API->>N: signals, score and decision
    N-->>API: BLOQUEAR / block (≈1.5 ms)
    API->>C: creates the alert from the fixed template
    API-->>S: purchase BLOQUEADA (blocked) + alert id
    API->>T: audit in the background
    T->>W: chat with 5 tools
    W-->>T: JSON report
    C->>W: write the alert (background)
    W-->>C: Granite's text
    Note over C: only replaces the fixed template<br/>if it passes the anti-scam rules
    A->>S: "Não fui eu" (it wasn't me)
    S->>API: POST /api/notificacoes/{id}/resposta
    API->>API: purchase stays blocked<br/>and becomes a "fraud" label
    F->>S: opens the branch queue
    S->>API: GET /api/filial/compras/{id}
    API-->>S: signals, what drove the score, AI opinion,<br/>member's answer
```

### 3.2 The statuses of a purchase

The status names are the values used by the system: `APROVADA` (approved), `AGUARDANDO`
(waiting for the member), `BLOQUEADA` (blocked) and `CONTESTADA` (disputed).

```mermaid
stateDiagram-v2
    [*] --> APROVADA: decision APROVAR (approve)
    [*] --> AGUARDANDO: decision PEDIR_CONFIRMACAO (ask)
    [*] --> BLOQUEADA: decision BLOQUEAR (block)
    AGUARDANDO --> APROVADA: member answers "it was me"
    AGUARDANDO --> BLOQUEADA: member answers "it wasn't me"
    AGUARDANDO --> BLOQUEADA: auditor blocks
    BLOQUEADA --> APROVADA: auditor blocked and member answers "it was me"
    APROVADA --> CONTESTADA: "I don't recognize this purchase" (blocks the card)
```

- **Balance and limit:** only simulated purchases that become `APROVADA` change them (debit
  deducts from the balance; credit uses the limit), exactly once. A dispute returns the amount.
- **Sentinela's block:** it stays blocked even if the member says "it was me"; the case goes to
  the branch.

### 3.3 The auditor blocks, and the automatic release

```mermaid
sequenceDiagram
    actor F as Auditor
    participant API as API
    actor A as Member
    F->>API: POST /api/filial/compras/{id}/bloqueio (optional note)
    API-->>F: BLOQUEADA · "Blocked by Rafael Moura"
    Note over A: sees "Blocked by a branch analyst"<br/>and the generic reason
    alt member answers "it was me"
        A->>API: answer "sim" (yes)
        API->>API: purchase goes back to APROVADA (balance once)<br/>block counts as "released later"
    else member answers "it wasn't me"
        A->>API: answer "nao" (no)
        API->>API: stays BLOQUEADA<br/>block counts as "correct"
    end
```

### 3.4 The alert to the member

```mermaid
flowchart TD
    A["Purchase asks for confirmation or is blocked"] --> B["Alert is created from the<br/>fixed template (right away)"]
    B --> C["Granite writes a better text<br/>in the background"]
    C --> D{"Passes the<br/>rules?"}
    REG["Anti-scam rules:<br/>starts with 'Sicredi:'<br/>up to 160 characters<br/>no links<br/>never asks for a password or code<br/>only the real amount, date and time"] -.- D
    D -->|yes| E["Granite's text replaces the fixed one<br/>(if the alert is still waiting)"]
    D -->|no| F["The fixed template stays"]
```

### 3.5 From the member's answer to retraining

```mermaid
flowchart LR
    R1["'Não fui eu'<br/>(it wasn't me)"] --> F["label: fraud"]
    R2["'Fui eu'<br/>(it was me)"] --> L["label: legitimate"]
    R3["'Não reconheço'<br/>(I don't recognize it)<br/>approved purchase"] --> F2["label: fraud<br/>the model let through"]
    R4["auditor block<br/>with no answer"] --> N["no label"]
    F & L & F2 & N --> CSV[("data/rotulos_retreino.csv<br/>append-only · no identifiers<br/>with the 11 variables the model saw")]
    CSV --> EXP["python -m src.exportar_retreino"] --> PQ[("data/retreino.parquet<br/>ready for training")]
```

Retraining itself is outside this delivery: the champion model does not change.

---

## 4. The areas of the website

### 4.1 Member (mobile)

| Screen | What it has |
| --- | --- |
| Home | Balance, available limit, cards, shortcuts, pending alerts and the latest purchases |
| Simulate a purchase | Three ready-made scenarios (regular purchase, late-night online, many in a row) and the full form |
| "Foi você?" (Was it you?) | Message from Sicredi, amount, when, card, and the "Fui eu" (it was me) and "Não fui eu" (it wasn't me) buttons |
| Purchase details | Status, who blocked it, when and the generic reason; "Não reconheço esta compra" (I don't recognize this purchase) on approved ones |
| Statement | Purchases grouped by month, with status filters |
| Chat | Questions about spending and blocked purchases, answered by Granite; "Conversar com gerente" (talk to a manager, simulated) |

| Statement | Chat with Granite |
| --- | --- |
| ![Member statement grouped by month](docs/imagens/telas/06-associado-extrato.png) | ![Member chat with an answer from IBM Granite](docs/imagens/telas/07-associado-chat.png) |

### 4.2 Branch: auditor and manager (desktop)

The auditor sees only their own branch's queue, sorted by score. The purchase panel shows the
signals, what drove the score, the explanation, the AI opinion, the member's answer and the
aggregated history. The auditor can block a purchase that is still waiting for the member.

![Auditor blocks a purchase that is waiting for the member](docs/imagens/telas/09-filial-bloqueio.png)

The manager follows the branch: decisions by purchase type, model accuracy based on the members'
answers, frauds the model approved (disputes) and each auditor's blocks.

![Branch manager panel](docs/imagens/telas/10-gerente-painel.png)

### 4.3 Headquarters (desktop)

Headquarters adds up the branches, compares them and shows the model on the whole test set (see
the image in [See it working](#see-it-working)).

### 4.4 Performance and How it works

| Performance | How it works |
| --- | --- |
| ![Performance page: indicators, model and AI side by side, and protected value](docs/imagens/telas/12-desempenho.png) | ![How it works page: the four steps and the 9 signals](docs/imagens/telas/13-como-funciona.png) |

---

## 5. The data

### 5.1 The dataset

Sicredi provided a synthetic dataset of card purchases from 2025: **160,000 purchases and 146
frauds (0.09%)**, with 297 columns. The label is `feedback_label`; the `fraud` column has
systematic errors and is not used. The dataset we received differs from the one described in the
guidelines (900,000 rows and 900 frauds), and **all frauds are between January and March**.

![Frauds per month: only January, February and March have frauds](docs/imagens/graficos/fraudes_por_mes.png)

![Frauds per hour: all of them late at night](docs/imagens/graficos/fraudes_por_hora.png)

- **All** 146 frauds happen late at night (midnight to 4 a.m.); 124 were on credit and 135
  card-not-present.
- Details, with statistics per variable: [docs/analise-exploratoria.md](docs/analise-exploratoria.md)
  (in Portuguese).

### 5.2 What goes in and what never goes in

```mermaid
flowchart TD
    CSV[("Sicredi CSV<br/>297 columns")] --> P["src/preparar_dados.py"]
    P --> PQ[("transacoes_preparadas.parquet<br/>16 columns")]
    P -. drops .-> X["🚫 Leakage<br/>fraud_score, visa/mc_fraud_score,<br/>decision, transaction_status,<br/>action_code, reason_code, alert_id,<br/>dispute_*, fdz_*, oob_*, fraud"]
```

The dropped columns would give the answer away or only exist after the decision. The `decision`
column (approve/deny) is a synthetic field that the data dictionary does not document as the
decision of a real system, and every "deny" in it is a fraud; that is why it is not used, not even
as a comparison.

---

## 6. Machine learning

### 6.1 The pipeline

```mermaid
flowchart TD
    A[("CSV")] --> B["preparar_dados.py<br/>16 columns, derived variables"]
    B --> C[("parquet")]
    C --> D["treinar_modelo.py<br/>training: Jan–Feb (25,923 purchases, 92 frauds)"]
    D --> E[("modelos/sentinela.joblib<br/>imputer → scaler → logistic regression")]
    E --> F["agente.py<br/>signals + score + decision"]
    C --> G["avaliar_agente.py<br/>test: March (13,608, 54 frauds)"]
    F --> G
    G --> H[("modelos/*.json")]
    E --> I["avaliar_rigor.py · analisar_custos.py<br/>analisar_dados.py · avaliar_ia.py"]
    I --> H
```

### 6.2 The model's 11 variables

| Variable | What it is |
| --- | --- |
| `valor` | Purchase amount in reais |
| `hora` | Hour of the day (0 to 23) |
| `madrugada` | 1 if the purchase was before 5 a.m. |
| `credito` | 1 if it was on credit |
| `nao_presente` | 1 if the card was not present (online purchase) |
| `ip_pais_desconhecido` | 1 if the IP has no identified country |
| `vel_cartao_terminal_1h` | Card uses at terminals in the last hour |
| `qtd_transacoes_cartao_1min` | Card purchases in the last minute |
| `qtd_token_carteira_3m` | Digital wallet uses in 3 months |
| `dist_terminal_anterior_km` | Distance from the previous purchase's terminal |
| `risco_estabelecimento` | Merchant risk (0 to 100) |

### 6.3 The 9 warning signals

Simple, explainable rules, computed before the score:

| Signal | Fires when |
| --- | --- |
| Fast use at terminals | Card used 10 times or more at terminals in the last hour |
| Burst in the last minute | 5 or more card purchases in the last minute |
| Heavily used digital wallet | 30 or more token uses in 3 months |
| Geographic jump | Terminal more than 100 km from the previous one |
| Late night | Purchase between midnight and 4 a.m. |
| High amount | Amount above R$ 150 |
| Credit, card not present | Online purchase on credit |
| Unknown IP country | IP address with no identified country |
| Risky merchant | Merchant risk of 40 or more |

![The 9 signals: how often they fire on frauds and on legitimate purchases](docs/imagens/graficos/sinais.png)

The three speed signals show up in more than 90% of frauds and in almost no legitimate purchase.
Late night and credit without the card show up in all or almost all frauds, but also in many
normal purchases; on their own they are not enough.

### 6.4 The model: logistic regression

The model is a three-step pipeline: it fills in missing values (`imputer`), standardizes the
variables (`scaler`) and applies the **logistic regression**, which gives the probability of
fraud. The score is that probability on a 0 to 100 scale. Why this model (ADR-003): it tied with
a gradient boosting model and it explains the score variable by variable.

![Logistic regression coefficients](docs/imagens/graficos/coeficientes.png)

The speed variables and the distance between terminals are the ones that raise the risk the most.

### 6.5 From score to decision

```mermaid
flowchart TD
    N["Score from 0 to 100<br/>+ signals fired"] --> B{"score ≥ 70<br/>or unknown IP country?"}
    B -->|yes| BL["⛔ BLOCK<br/>and alert the member"]
    B -->|no| C{"score ≥ 30<br/>or 3 or more signals?"}
    C -->|yes| PC["⚠️ ASK FOR CONFIRMATION<br/>'Was it you?'"]
    C -->|no| AP["✅ APPROVE"]
```

The 3-signal rule is a safety margin: in March it produced the 159 confirmation requests (no fraud
among them), for when real data is not as separable.

### 6.6 What drove the score

For each purchase, each variable's contribution is `coefficient × standardized value`; the sum of
the contributions plus the intercept is the log-odds of the score. The auditor sees exactly what
pushed the score up (red) or down (green), and the AI uses the same information as a tool.

### 6.7 Rigorous evaluation

Everything is in [docs/avaliacao.md](docs/avaliacao.md) (in Portuguese), generated by
`python -m src.avaliar_rigor` and `python -m src.analisar_custos`.

- **Temporal validation** on two windows (Jan → Feb and Jan–Feb → Mar): PR-AUC 1.00 on both.
- **Bootstrap** with 1,000 resamples: 100% recall and precision on all of them.
- **Comparison of approaches:**

![Approaches compared: rules only, model only and gradient boosting](docs/imagens/graficos/abordagens.png)

- **Ablation:** removing any single variable changes nothing; removing the three speed variables
  together drops PR-AUC to 0.861. They carry the signal.

![Variable ablation](docs/imagens/graficos/ablacao.png)

- **Calibration:** Brier 0.000007. The 13,554 legitimate purchases score below 10; the 54
  frauds, above 70.

![Score calibration](docs/imagens/graficos/calibracao.png)

- **Cut-off score:** from 5 to 70, the 54 frauds stay above the cut-off with only 54 model alerts.

![Cut-off score curve](docs/imagens/graficos/curva_de_corte.png)

---

## 7. The AI audit

### 7.1 How the auditor agent works

```mermaid
sequenceDiagram
    participant API as API
    participant AG as Auditor agent
    participant W as watsonx.ai (Granite)
    participant FE as Tools
    API->>AG: purchase + model analysis
    AG->>W: instructions + purchase data (no ids)
    loop up to 6 rounds, 30 s at most
        W-->>AG: asks for a tool
        AG->>FE: runs it
        FE-->>AG: result (no identifiers)
        AG->>W: tool result
    end
    W-->>AG: JSON report
    AG->>AG: validates the JSON and computes the opinion
    AG-->>API: CONFIRMA · DIVERGE · INCONCLUSIVO
```

| Tool | What it returns |
| --- | --- |
| `sinais_da_transacao` | Signals fired and empty fields of the purchase |
| `contribuicoes_da_nota` | Variables that most raised or lowered the score |
| `historico_do_cartao` | Summary of the same card's latest purchases |
| `perfil_do_cliente` | The customer's spending pattern before this purchase |
| `perfil_do_estabelecimento` | The pattern of purchases at the same merchant |

The report has the risk according to the AI (low, suspicious or high), the confidence, the
explanation, the evidence for and against and the missing data. The **opinion** compares the AI's
risk with the model's decision: it confirms (`CONFIRMA`), diverges (`DIVERGE`) or is inconclusive
(`INCONCLUSIVO`, with no risk or low confidence). Without credentials, or if watsonx.ai fails, the
**local mode** applies the signal rule and nothing stops.

### 7.2 Why the model decides and the AI audits

On 254 March purchases (the 54 frauds and 200 legitimate ones), all audited by watsonx.ai:

![Model versus AI: alerts, precision and time](docs/imagens/graficos/ia_contra_modelo.png)

Both find the 54 frauds, but the AI alone raises more than twice as many alerts and is a thousand
times slower. A card purchase needs an answer in milliseconds: the model decides and the AI audits
(ADR-012). The AI agrees with 88.9% of the blocks and with 100% of the confirmation requests.

---

## 8. API

Interactive documentation at http://localhost:8000/docs. The full contract is in
[ESPECIFICACAO.md](ESPECIFICACAO.md) (in Portuguese), sections 12 to 17.

| Group | Routes |
| --- | --- |
| Core | `GET /api/saude` · `POST /api/analisar` · `GET /api/fila` · `GET /api/transacoes/{id}` · `GET /api/metricas` |
| Audit | `POST /api/transacoes/{id}/auditoria` · `GET /api/auditorias/{id}` |
| Alerts | `GET /api/notificacoes` · `GET /api/notificacoes/{id}` · `POST /api/notificacoes/{id}/resposta` |
| Session | `GET /api/sessao/perfis` · `POST /api/sessao` (returns the token for the `X-Sessao` header) |
| Member | `GET /api/associado/inicio` · `GET /api/associado/extrato` · `GET /api/associado/compras/{id}` · `POST /api/associado/compras` · `POST /api/associado/compras/{id}/contestacao` · `POST /api/associado/chat` · `POST /api/associado/chat/gerente` |
| Branch | `GET /api/filial/fila` · `GET /api/filial/compras/{id}` · `POST /api/filial/compras/{id}/bloqueio` · `GET /api/filial/metricas` |
| Headquarters | `GET /api/matriz/metricas` |

Example, the decision on a purchase:

```bash
curl -s -X POST localhost:8000/api/analisar -H 'Content-Type: application/json' \
  -d '{"valor": 450, "hora": 2, "madrugada": 1, "credito": 1, "nao_presente": 1,
       "ip_pais_desconhecido": 1, "qtd_transacoes_cartao_1min": 6, "vel_cartao_terminal_1h": 12,
       "qtd_token_carteira_3m": 30, "dist_terminal_anterior_km": 300, "risco_estabelecimento": 70}'
```

---

## 9. Privacy and security

```mermaid
flowchart LR
    subgraph Local["On the machine"]
        B[("Dataset with card,<br/>customer and merchant ids")]
        F["Tools and rules"]
    end
    subgraph Nuvem["IBM watsonx.ai"]
        G["Granite"]
    end
    B --> F
    F -->|"only values, signals,<br/>contributions and aggregates"| G
    F -. "never: ids, name,<br/>label, decision column" .-x G
```

| Profile | Sees | Does not see |
| --- | --- | --- |
| Member | Their own purchases, with a generic reason; "Branch analyst" when an auditor blocked one | Signals, score, AI opinion and the auditor's name |
| Auditor | The branch queue with shortened name and last card digits, the technical details and the aggregated history | The member's balance, statement and full name; other branches |
| Manager | The same as the auditor, plus the branch metrics | Other branches |
| Headquarters | The numbers of every branch | The queue and the purchase details |

- **Anti-scam rules** on every message to the member: starts with "Sicredi:", up to 160
  characters, no links, never asks for a password, code or card details.
- **Credentials** only in `.env`, which does not go into Git and which Bob cannot read.
- Details in [docs/privacidade.md](docs/privacidade.md) (in Portuguese).

---

## 10. Running it in detail

### 10.1 watsonx.ai

```bash
cp .env.example .env
```

Fill in `.env`:

| Variable | What it is |
| --- | --- |
| `WATSONX_APIKEY` | IBM Cloud API key |
| `WATSONX_PROJECT_ID` | Project ID on watsonx.ai |
| `WATSONX_URL` | Region URL (for example, `https://us-south.ml.cloud.ibm.com`) |
| `WATSONX_MODELO` | `ibm/granite-4-h-small` |

Check http://localhost:8000/api/saude: `"auditoria": "watsonx"` when `.env` was read; `"local"`
when it was not.

### 10.2 Profiles to sign in with (no password)

| Branch | Manager | Auditors | Members |
| --- | --- | --- | --- |
| Centro | Helena Castro | Rafael Moura, Júlia Prates | Ana Souza, Bruno Teixeira, Carla Mendes, Diego Prado, Elisa Rocha |
| Norte | Marcos Viana | Tiago Nunes, Paula Reis | Carlos Lima, Fernanda Alves, Gustavo Pires, Isabela Costa, João Martins |
| Headquarters | Sofia Andrade (board) | — | — |

Names, balances and branches are fictional; each member is linked to a real March customer from
the dataset, so they have a statement and a history.

### 10.3 Other ways to run it

```bash
cd web && NEXT_PUBLIC_USAR_MOCK=1 npm run dev       # website without the API, with sample data
cd web && npm run build && npx next start -p 3000  # website in production mode
```

State (simulated purchases, alerts, blocks) lives in memory: restarting the API resets
everything. The labels for retraining are kept in `data/rotulos_retreino.csv`.

### 10.4 Scripts

```bash
python -m src.preparar_dados      # CSV → data/transacoes_preparadas.parquet
                                  # (first: gunzip -k data/case_transacoes_cartoes_sintetico_900k.csv.gz)
python -m src.treinar_modelo      # modelos/sentinela.joblib and metricas.json
python -m src.avaliar_agente      # checks the March numbers
python -m src.analisar_dados      # modelos/eda.json and docs/analise-exploratoria.md
python -m src.avaliar_rigor       # modelos/avaliacao_rigorosa.json
python -m src.analisar_custos     # modelos/custos.json
python -m src.avaliar_ia          # modelos/ia_contra_modelo.json (needs .env; ~30 min)
python -m src.exportar_retreino   # data/retreino.parquet from the labels
```

---

## 11. Quality and tests

```bash
python -m black --check . && python -m ruff check . && python -m pytest -q
python -m src.avaliar_agente
cd web && npm run lint && npm run typecheck && npm test && npm run build
```

- **473 Python tests** and **99 website tests**, run by the "Qualidade" (Quality) CI on GitHub
  Actions on every Pull Request.
- **Conformance tests** (`tests/test_conformidade_nucleo.py` and
  `tests/test_conformidade_api.py`): the "done" bar. They check the model's exact numbers, the
  forbidden columns, the decision boundaries, reproducibility and the API contract.
- **Contract tests** for the member, branch and headquarters areas
  (`tests/test_contrato_refatoracao.py`).

```mermaid
flowchart TD
    I["Issue"] --> B["branch"] --> C["code + tests"] --> P["local gate"] --> PR["Pull Request"] --> CI{"CI 'Qualidade'"}
    CI -->|green| M["merge"]
    CI -->|red| C
```

---

## 12. How we used IBM Bob

IBM Bob was the project's planner and executor. We planned the architecture and the backlog with
it, detailed every Issue with it, and each team member carried out their Issues in Agent mode,
always starting from the same context files:

- **[`AGENTS.md`](AGENTS.md):** the 9-step protocol per Issue, coding standards, privacy and
  when to stop and ask.
- **[`ESPECIFICACAO.md`](ESPECIFICACAO.md):** the contract with the exact numbers.
- **[`docs/backlog.md`](docs/backlog.md):** every Issue with its allowed files and acceptance
  criteria.
- **`.bobignore`:** keeps Bob from opening the data and the credentials.
- **`.bob/custom_modes.yaml`:** the "Auditor Sentinela" (Sentinela Auditor) mode, which runs the
  quality gate without editing anything.

The conformance tests, which Bob is not allowed to change, tell when an Issue is done.

These files are written in Portuguese.

---

## 13. Limits and next steps

- **Synthetic, highly separable data.** The model was trained on only 92 frauds; the 54 of 54
  comes from the dataset, not from an exceptional model. With real data, the numbers would be
  lower.
- **A different dataset from the one described.** 160,000 rows and 146 frauds, against 900,000
  and 900 in the guidelines; frauds only between January and March.
- **Simulations.** The member app, the login and the conversation with the manager are simulated;
  in production, the alert would go by SMS or push notification.
- **In-memory state.** Restarting the API erases simulated purchases, alerts and blocks.

Next steps: a database through a new adapter (Issue #107), periodic retraining with the collected
labels, drift monitoring and integration with a real alert channel.

---

## 14. Documentation map

The documents below are written in Portuguese.

| File | Contents |
| --- | --- |
| [ESPECIFICACAO.md](ESPECIFICACAO.md) | Contract: data, model, agent, API, audit, channel and the three areas |
| [docs/arquitetura.md](docs/arquitetura.md) | Containers and the flow of a suspicious purchase |
| [docs/decisoes.md](docs/decisoes.md) | The 17 architecture decisions (ADRs) |
| [docs/analise-exploratoria.md](docs/analise-exploratoria.md) | What the data shows |
| [docs/avaliacao.md](docs/avaliacao.md) | Temporal windows, bootstrap, approaches, ablation, calibration and cost |
| [docs/privacidade.md](docs/privacidade.md) | What Sentinela reads, what goes to the AI and what each profile sees |
| [docs/requisitos.md](docs/requisitos.md) | What the challenge asks for and how each item is met |
| [docs/backlog.md](docs/backlog.md) | Issues, owners and acceptance criteria |
| [docs/prototipo/index.html](docs/prototipo/index.html) | High-fidelity prototype of the visual design |
