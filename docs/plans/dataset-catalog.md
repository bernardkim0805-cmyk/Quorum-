# Work-type dataset catalog

Status: proposed coverage, not a populated dataset. This catalog defines 120 task families in 15 groups and three illustrative variants per family. It is broad coverage for planning; new provider and domain tasks can extend it. No finite list covers every possible user request.

The subsequently supplied [Sharvesh routing engine](../reference/routing-engine-sharvesh.md) adds six step types, quality bars, a monetary-cost/speed objective, cascades, and quality-table learning. These require the [routing-specific coverage supplement](routing-dataset-coverage.md). This catalog alone is not exhaustive for that engine. The user clarified that token efficiency means monetary cost derived from token usage: the earlier two-weight profiles map to cost/quality weights with speed weight zero; three-weight presets also exercise speed.

## Dataset unit

A dataset example is a task plus candidate plans, measured or explicitly simulated outcomes, supplied agent validation/quality signals, user preferences, and expected preference ranking. The checker consumes supplied answer assessments; it does not duplicate answer correctness evaluation. Include a stable task family, domain tags, complexity, task lineage, objective version, and normalization reference.

For each family, vary token/quality weights from 0/100 to 100/0 in steps of ten, plus custom fractional weights. Reuse measured candidate outcomes across weight profiles only when the plans and execution conditions are unchanged; do not fabricate new measurements. Changing weights can change the algorithm's proposed plan, which then needs its own execution record.

## Full coverage list

| Group | Primary supplied outcome signals | Typical efficiency risks |
|---|---|---|
| Building new software projects | Agents supply requirements coverage, artifact validation, and maintainability scores. | Repeated scaffolding; unnecessary dependencies; premature agent fan-out |
| Working on existing software | Agents supply existing test results, regression status, and requested-change coverage. | Reading whole repositories; duplicate exploration; repeated rebuilds |
| Infrastructure and operations | Responsible agents supply configuration validation, runbook outcomes, and reliability scores. | Repeated environment setup; excessive polling; unnecessary redeployment |
| Explaining concepts | Teaching agents or users supply comprehension, relevance, level-fit, and explanation quality. | Overlong responses; redundant analogies; needless research or tools |
| Teaching and coaching | Teaching agents or learners supply exercise outcomes, progress, level-fit, and helpfulness. | Repeating mastered material; irrelevant exercises; overly long feedback loops |
| Research and evidence gathering | Research agents supply evidence coverage, citation support, relevance, and recency scores. | Redundant searches; repeated source fetching; excessive source context |
| Writing and language | Writing agents or users supply brief adherence, style, meaning preservation, and usefulness. | Repeated drafting; excessive alternatives; rewriting unaffected sections |
| Planning and decision support | Planning agents or users supply constraint satisfaction, feasibility, coverage, and usefulness. | Unnecessary alternatives; repeated decomposition; over-detailed plans |
| Math and quantitative tasks | Math agents supply their validation status, solution quality, and explanation score. | Unnecessary solver calls; repeated derivations; excessive explanation for a numeric request |
| Tabular data and analytics | Data agents supply schema checks, reconciliation results, and analytical usefulness. | Full-table context injection; repeated scans; duplicated transformations |
| ML and experiment workflows | ML agents supply experiment validity, held-out metrics, and artifact reproducibility. | Redundant training; repeated preprocessing; overlarge search spaces |
| Office and business artifacts | Artifact agents or users supply content coverage, formatting, accessibility, and usability scores. | Repeated rendering; unnecessarily large artifacts; repeated full-document regeneration |
| Media, capture, and design | Media agents or users supply recognition, fidelity, relevance, accessibility, and artifact quality. | Repeated full-resolution processing; duplicate capture; excessive sampling or generation |
| API and tool workflows | Adapters and responsible agents supply operation status, schema validation, and task outcome. | Redundant calls; pagination overhead; avoidable retries; repeated discovery |
| Multi-agent execution patterns | Executor and agent validation signals supply completion, reconciliation, and outcome evidence. | Coordination overhead; duplicated work; wasted retries; stalled dependencies |

### Building new software projects

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `command-line-tool` | CLI tool | single command; multi-command workflow; streaming input |
| `library-sdk` | Library or SDK | small utility; typed client library; compatibility layer |
| `http-backend` | HTTP backend | CRUD service; authenticated workflow; background jobs |
| `web-frontend` | Web frontend | single page; component library; data-heavy application |
| `full-stack-product` | Full-stack product | prototype; multi-feature product; multi-service integration |
| `desktop-application` | Desktop application | local utility; file-aware workflow; cross-platform package |
| `mobile-application` | Mobile application | single platform; offline workflow; shared backend client |
| `data-pipeline-project` | Data pipeline project | batch import; incremental processing; scheduled pipeline |

### Working on existing software

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `bug-fix` | Bug investigation and repair | localized bug; cross-module bug; intermittent bug |
| `feature-extension` | Feature extension | small behavior; multi-module feature; backward-compatible extension |
| `refactoring` | Refactoring | local cleanup; boundary extraction; architecture change |
| `dependency-upgrade` | Dependency upgrade | patch upgrade; breaking upgrade; conflicting dependencies |
| `test-development` | Test development | unit tests; integration tests; regression reproduction |
| `schema-migration` | Schema or data migration | small schema; compatibility window; large staged migration |
| `performance-tuning` | Performance tuning | CPU hot path; memory pressure; network bottleneck |
| `authorized-security-repair` | Authorized security repair | input validation; credential handling; permission boundary |

### Infrastructure and operations

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `ci-pipeline` | CI pipeline work | simple checks; build matrix; dependency caching |
| `container-environment` | Container environment | single image; multi-service stack; reproducible build |
| `infrastructure-config` | Infrastructure configuration | local sandbox; staged environment; multi-component setup |
| `observability` | Observability configuration | log routing; metric dashboard; alert design |
| `deployment-plan` | Deployment and rollback planning | single release; staged rollout; rollback rehearsal |
| `database-operations` | Database maintenance planning | index change; backup verification; restore rehearsal |
| `local-automation` | Local automation | one-shot command; scheduled task; file-processing workflow |
| `access-configuration` | Access configuration review | one service; scoped integration; multi-role access map |

### Explaining concepts

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `beginner-explanation` | Beginner explanation | one paragraph; worked example; step-by-step lesson |
| `advanced-explanation` | Advanced explanation | formal definitions; edge cases; expert tradeoffs |
| `mechanism-explanation` | How something works | component overview; causal chain; interactive process |
| `mathematical-explanation` | Mathematical explanation | intuition; derivation; worked numerical example |
| `analogy-explanation` | Analogy-led explanation | everyday analogy; analogy limitations; multiple perspectives |
| `comparison-explanation` | Concept comparison | two alternatives; decision criteria; nuanced boundary cases |
| `misconception-repair` | Misconception correction | single misconception; conflicting assumptions; follow-up clarification |
| `code-walkthrough` | Code walkthrough | one function; multi-file flow; cross-language parallels |

### Teaching and coaching

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `lesson-plan` | Lesson planning | single lesson; multi-session sequence; prerequisite-aware plan |
| `curriculum` | Curriculum design | short course; semester outline; role-specific learning path |
| `practice-problems` | Practice generation | drills; applied problems; mixed-difficulty set |
| `quiz-feedback` | Quiz and feedback | short quiz; rubric-based feedback; adaptive follow-up |
| `study-guide` | Study guide | topic summary; exam revision; spaced-review schedule |
| `guided-debugging` | Guided debugging | hint only; staged hints; complete walkthrough |
| `interview-practice` | Interview practice | technical interview; explanation practice; behavioral practice |
| `adaptive-tutoring` | Adaptive tutoring | new learner; changing understanding; returning learner |

### Research and evidence gathering

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `fact-lookup` | Fact lookup | single fact; ambiguous entity; conflicting sources |
| `multi-source-research` | Multi-source research | narrow question; broad question; conflicting evidence |
| `literature-review` | Literature review | small paper set; large corpus; evolving field |
| `product-comparison` | Product or tool comparison | two options; many constraints; changing specifications |
| `evidence-extraction` | Evidence extraction | one source; cross-document table; source-linked synthesis |
| `claim-verification` | Claim verification | one claim; claim bundle; incomplete evidence |
| `research-update` | Updating prior research | small new evidence; changed conclusion; stale sources |
| `technical-investigation` | Technical investigation | documented behavior; undocumented edge; competing hypotheses |

### Writing and language

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `original-draft` | Original drafting | short message; long article; structured report |
| `editing` | Editing | copyedit; structural edit; targeted revision |
| `summarization` | Summarization | short source; long source; multiple sources |
| `audience-rewrite` | Audience adaptation | executive summary; beginner rewrite; technical rewrite |
| `translation` | Translation | short text; long document; domain terminology |
| `localization` | Localization | regional wording; UI strings; mixed-format content |
| `technical-documentation` | Technical documentation | API guide; onboarding guide; troubleshooting guide |
| `creative-writing` | Creative writing | short scene; constrained style; long-form continuity |

### Planning and decision support

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `requirements-discovery` | Requirements analysis | clear brief; ambiguous brief; changing requirements |
| `option-ranking` | Option ranking | few choices; many criteria; incomplete preferences |
| `project-planning` | Project planning | small deliverable; dependency network; multi-phase project |
| `scheduling` | Scheduling | single schedule; resource constraints; changing availability |
| `scenario-analysis` | Scenario analysis | few assumptions; sensitivity sweep; uncertain inputs |
| `risk-review` | Risk review | simple project; multi-party dependency; uncertain evidence |
| `effort-estimation` | Effort estimation | small change; large project; limited historical data |
| `strategy-comparison` | Strategy comparison | short horizon; long horizon; conflicting objectives |

### Math and quantitative tasks

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `arithmetic` | Arithmetic and units | single calculation; multi-step calculation; unit conversion |
| `algebra` | Algebra | equations; symbolic manipulation; parameterized problem |
| `calculus` | Calculus | derivative; integral; applied rate problem |
| `statistics` | Statistics | descriptive summary; estimation; hypothesis comparison |
| `probability` | Probability | discrete model; conditional reasoning; simulation |
| `numerical-computation` | Numerical computation | root finding; approximation; stability-sensitive calculation |
| `optimization` | Optimization | linear constraints; nonlinear objective; discrete search |
| `proof-explanation` | Proof and formal reasoning | short proof; counterexample; proof critique |

### Tabular data and analytics

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `data-cleaning` | Data cleaning | missing fields; inconsistent types; duplicate records |
| `data-transformation` | Data transformation | simple mapping; nested transformation; incremental update |
| `data-joining` | Joining datasets | two tables; many tables; uncertain keys |
| `structured-extraction` | Structured extraction | regular text; mixed-format documents; partial fields |
| `spreadsheet-formulas` | Spreadsheet formulas | single formula; dependent workbook; cross-sheet analysis |
| `exploratory-analysis` | Exploratory analysis | small table; wide table; time series |
| `chart-generation` | Chart generation | single chart; comparative chart; interactive dashboard |
| `anomaly-review` | Anomaly review | simple outlier; contextual anomaly; changing baseline |

### ML and experiment workflows

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `dataset-validation` | Dataset validation | schema checks; label coverage; split review |
| `feature-engineering` | Feature engineering | few features; high-dimensional input; leakage-sensitive features |
| `model-baseline` | Model baseline | simple predictor; classifier; ranking model |
| `model-training` | Model training | small data; medium data; resource-constrained training |
| `hyperparameter-search` | Hyperparameter search | small grid; adaptive search; limited budget |
| `model-evaluation` | Model evaluation | standard test; grouped holdout; temporal holdout |
| `inference-pipeline` | Inference pipeline | single item; batch inference; online request |
| `drift-monitoring` | Drift monitoring | data shift; model change; preference shift |

### Office and business artifacts

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `document-report` | Document or report | short memo; long report; template-based artifact |
| `presentation` | Presentation | short deck; detailed deck; revision to existing deck |
| `pdf-workflow` | PDF workflow | extraction; form preparation; annotated document |
| `business-workbook` | Business workbook | tracker; forecasting workbook; scenario workbook |
| `meeting-notes` | Meeting notes | short meeting; long transcript; multi-meeting synthesis |
| `email-draft` | Email drafting | brief reply; detailed brief; multi-recipient adaptation |
| `task-tracker` | Task tracker | single task list; project tracker; recurring workflow |
| `executive-brief` | Executive brief | one-page brief; decision memo; updated status brief |

### Media, capture, and design

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `screen-context` | Screen and cursor context | small selection; whole window; multiple displays |
| `image-understanding` | Image understanding | one image; image comparison; dense diagram |
| `image-generation` | Image generation | single asset; variations; iterative refinement |
| `image-editing` | Image editing | local edit; layout change; style transformation |
| `ocr` | OCR | clean scan; noisy scan; multi-page document |
| `audio-transcription` | Audio transcription | short clip; long recording; multiple speakers |
| `video-summary` | Video analysis and summary | short clip; long video; sparse key frames |
| `diagram-design` | Diagram and visual design | simple flow; architecture diagram; detailed visual explanation |

### API and tool workflows

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `api-read` | API read or lookup | single request; filtered lookup; cached response |
| `api-pagination` | Paginated retrieval | few pages; large listing; incremental retrieval |
| `api-write` | API write | confirmed write; rejected write; confirmation lost |
| `api-bulk` | Bulk operations | small batch; large batch; partial success |
| `api-sync` | Cross-service synchronization | one-way sync; two-way sync; conflict handling |
| `mcp-tool-discovery` | MCP discovery and execution | few tools; large catalog; changing capabilities |
| `webhook-workflow` | Event and webhook workflow | single event; duplicate delivery; out-of-order delivery |
| `api-auth-recovery` | Authentication and recovery | expired session; permission denial; credential unavailable |

### Multi-agent execution patterns

| Stable family ID | Work type | Dataset variants |
|---|---|---|
| `task-decomposition` | Task decomposition | single task; many subtasks; changing scope |
| `parallel-execution` | Parallel execution | independent tasks; limited workers; uneven task durations |
| `dependency-execution` | Dependency execution | chain; fork-join; deep dependency graph |
| `agent-handoff` | Agent handoff | small context; large context; repeated handoffs |
| `duplicate-work` | Duplicate-work handling | overlapping scopes; repeated discovery; duplicate dispatch |
| `checkpoint-resume` | Checkpoint and resume | process restart; user pause; partial artifact recovery |
| `failure-recovery` | Failure and uncertainty recovery | timeout; lost write confirmation; provider outage |
| `preference-change` | Preference-sensitive replanning | token-heavy preference; quality-heavy preference; preference changed mid-project |

## Project size is a separate axis

Apply domain tags across these task families rather than duplicating the taxonomy for every industry: games, education, commerce, finance, healthcare, law, life sciences, manufacturing, robotics/embedded systems, energy, public services, accessibility, and personal productivity. Also tag language, programming language/framework, modality, user expertise, and deployment target. Domain-specific answer assessment stays with the responsible agents and their existing validation process.

Do not label every project as a gigabyte-scale training example. Record distinct quantities: repository or source bytes, permitted working-set bytes, bytes actually read, extracted text bytes, model input/output tokens, tool calls, and generated artifact bytes. Source size is not model context size or training-dataset size. A large repository may need only a few relevant files for one request.

| Project/input tier | Illustrative source or working-set size | Cases to exercise |
|---|---|---|
| Small | Below 1 MB | Local edits, one short explanation, few files |
| Medium | 1–100 MB | Multi-file context, document bundles, moderate tables |
| Large | 100 MB–1 GB | Targeted retrieval, incremental processing, cached indexes |
| Very large | Above 1 GB | Bounded sampling, partitioning, remote or local artifact references |

These are proposed sampling bins in decimal bytes, not requirements or predictions of training volume. For teaching and explanation, audience/prerequisite depth and number of reasoning steps are more useful complexity axes than gigabytes. For audio/video, also record duration, resolution, frame/sample rate, and extraction strategy. Do not put a gigabyte of input into a model just because the source is large.

## Common coverage matrix for every applicable family

1. **Preferences:** 90/10, 50/50, 10/90, extremes, fractional custom weights, invalid weights, and explicit changes between runs. A mid-run change creates a new objective revision; do not silently rewrite the original objective.
2. **Candidate tradeoffs:** cheap/lower-quality, expensive/higher-quality, middle-ground, dominated plans, ties, incomparable quality scales, and no feasible candidate.
3. **Constraints:** no optional hard limits, explicit token budget, explicit quality floor, deadline, parallel-agent limit, and conflicting limits. Timing remains diagnostic unless included by the user.
4. **Scale and complexity:** small to very large inputs, shallow/deep dependencies, short/long outputs, one/many agents, narrow/broad tool catalogs, and partial context.
5. **Environment:** cold/warm caches, repeated requests, provider/model versions, network conditions, and stable/changed source snapshots.
6. **Failures and uncertainty:** before-send failures, rejected calls, sent writes with unknown effects, partial output, cancellation, dropped telemetry, incomplete token usage, and late reconciliation.
7. **Measurement scope:** work-item execution only versus all measured calls, including planning, checking, retries, and coordination; never compare different scopes as complete equivalents.
8. **Assessments:** supplied agent validation, normalized quality with provenance, missing assessments, conflicting signals, user feedback, and delayed feedback.
9. **Repairs:** original run, proposed change, paired rerun, observed utility difference, unsuccessful intervention, repeated trial, and unrelated environmental changes.
10. **Generalization:** unseen task families/variants, held-out projects, later time periods, and unfamiliar weight profiles. Group all related tasks and weight variants before splitting.

Use representative coverage and targeted boundary cases instead of materializing the entire Cartesian product. Start with a few priority families, then expand based on actual usage.

## Records and labels to collect

| Dataset layer | Required records | What it can establish |
|---|---|---|
| Work taxonomy | Family, domain tags, scale, variants, required capabilities | Coverage and routing, not optimal plans |
| Synthetic preference cases | Declared candidates, simulated tokens/quality, weights, expected rankings | Correct preference scoring and accounting |
| Execution observations | Request/plan versions, run and attempt IDs, scope, timing, usage, supplied quality | Measured outcomes for resource/quality prediction |
| User preference labels | User weights at request time, explicit comparison feedback, user constraints | Stated utility and feedback about satisfaction |
| Repair comparisons | Baseline/candidate runs, intervention, matched conditions, observed outcomes | Evidence about which change helped |
| Generalization holdout | Unseen project/task lineage, later-time runs, fixed measurement protocol | Transfer to cases not used for tuning |

A synthetic preferred candidate is best only within its declared candidate set and scoring definition. Real "ideal" resource counts and causal improvements are not known merely because a record is labeled ideal. Do not train the checker to prefer cheap failures or reject lower-quality successful results that the user intentionally prefers.

## Storage planning in GB

Estimate storage from actual records, not an unsupported requirement for gigabytes per category. The following are arithmetic planning assumptions, using decimal KB/GB and uncompressed data; they are not measured file sizes.

| Stage | Assumed task cases | Candidate executions per task | Metadata at 10 KB per execution | Ranking labels at 1 KB per task/profile | Combined metadata + rankings |
|---|---:|---:|---:|---:|---:|
| Starter: 12 priority families × 20 tasks | 240 | 3 | 0.0072 GB | 0.00264 GB for 11 profiles | 0.00984 GB |
| Coverage pilot: 120 families × 20 tasks | 2,400 | 3 | 0.072 GB | 0.0264 GB for 11 profiles | 0.0984 GB |
| Expanded observations: 120 families × 100 tasks | 12,000 | 5 | 0.60 GB | 0.132 GB for 11 profiles | 0.732 GB |

Under the expanded assumptions, each family contributes about 0.0061 GB of metadata and ranking labels, before source fixtures. Each eight-family group contributes about 0.0488 GB. This is a storage estimate, not a statistical sufficiency claim.

| Storage class | Groups | Additional planning allowance per group for unique source/artifact fixtures |
|---|---|---|
| Text/code | New software, existing software, infrastructure, explanations, teaching, planning, math, API workflows, multi-agent execution | 0.01–0.1 GB initially |
| Documents | Research, writing/language, office artifacts | 0.05–0.5 GB initially |
| Tabular | Tabular analytics, ML workflows | 0.1–1 GB initially |
| Media | Media/capture/design | 0.5–5 GB initially |

These allowances are discretionary caps, not downloads or data requirements. Inputs are deduplicated and referenced by local IDs/content hashes across plans and profiles. Long video/audio, full repository snapshots, rendered artifacts, and raw tool traces can dominate storage; measure representative samples before allocating more. Model weights, indexes, caches, backups, and environment dependencies are additional storage. Actual private content stays ignored.

## Suggested first twelve families

Start with concept explanation, code walkthrough, original drafting, summarization, project planning, bug repair, feature extension, API lookup, pagination, API writes, parallel execution, and agent handoff. These cover short answers, projects, multi-agent coordination, and the initial VoiceOS/API work without requiring a large media corpus. Add other groups after obtaining real usage and quality signals.

## Machine-readable catalog

[`work-type-catalog.json`](../../src/features/learning/fixtures/work-type-catalog.json) lists the same 120 stable family IDs, task variants, storage classes, supplied assessment signals, efficiency risks, and eleven standard weight profiles. The existing [preference fixtures](../../src/features/learning/fixtures/preference-cases.json) remain small scoring examples; the catalog does not populate training runs.
