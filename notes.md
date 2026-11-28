Yeah. This fits unusually well, and it becomes more interesting if you **don't** think of it as "GitHub but offline."

Think **Git as the database, PWA as the client**.

`isomorphic-git` is already essentially the substrate: it's pure JS, runs in browsers, operates on ordinary `.git` structures, and exposes things like logs/status/add/commit/fetch/push. Its browser model explicitly separates Git from the filesystem implementation, so you can supply browser-backed storage. [\[github.com\]](https://github.com/Coalesce-Software-Inc/isomorphicgit/blob/coalesce-main/README.md), [\[isomorphic-git.org\]](https://isomorphic-git.org/docs/en/next/quickstart)

### **The shape I'd build**

         	optional remote  
      	GitHub / Forgejo / etc.  
               	↑↓  
          	fetch / push  
               	│  
┌────────────────── PWA ──────────────────┐  
│                                     	│  
│  Repo UI                            	│  
│  ├─ files / tree                    	│  
│  ├─ commits / graph                 	│  
│  ├─ branches / tags                 	│  
│  ├─ blame / history                 	│  
│  ├─ diff viewer                     	│  
│  ├─ Markdown renderer               	│  
│  └─ search                          	│  
│         	│                       	│  
│    	isomorphic-git               	│  
│         	│                       	│  
│   	browser filesystem            	│  
│         	│                       	│  
│  	persistent local repo          	│  
└─────────────────────────────────────────┘

The browser support isn't theoretical. The project's docs demonstrate cloning a repo, reading its log, modifying files, checking status and staging changes entirely in-browser. [\[isomorphic-git.org\]](https://isomorphic-git.org/docs/en/next/quickstart)

And the upstream project remains active, with browser filesystem work still moving in 2026\. [\[github.com\]](https://github.com/isomorphic-git/isomorphic-git?tab=readme-ov-file), [\[github.com\]](https://github.com/orgs/isomorphic-git/repositories)

But here's the bit I think makes **your** version interesting:

### **Don't model GitHub pages. Model Git objects.**

GitHub tends toward:

`repo → website → files/issues/PRs`

I'd make yours:

`repository → refs → commits → trees → blobs`

Then let the UI be projections over that object graph.

Click a commit and the entire application gets a new context:

* tree at commit  
* rendered README at commit  
* file at commit  
* parent diff  
* annotations at commit  
* history leading to/from commit

URLs could naturally express it:

`/repo/foo/@main/README.md`

`/repo/foo/@a817bc/src/Foo.java`

`/repo/foo/commits/main`

`/repo/foo/diff/a817bc..deadbeef`

That makes it more like a **Git-native hypermedia browser** than a Github clone.

And then it connects rather nicely to your earlier Git/history ideas: annotations, AI descriptions, "git chat", richer commit metadata, etc. can be layered on without making some server-side forge the source of truth.

### **Local-first changes the product substantially**

A user could:

1. install the PWA;  
2. import/open/clone repositories;  
3. browse them with no account;  
4. remain completely functional offline;  
5. edit/commit locally;  
6. optionally attach a remote and synchronize.

A remote consequently becomes just:

> a synchronization endpoint for a repository you already possess.

That's a significantly nicer conceptual model than "your project lives on GitHub."

There is one ugly boundary: **remote HTTP interoperability**. The isomorphic-git browser example itself needs a CORS proxy for cloning from GitHub because the relevant endpoint doesn't expose the necessary CORS behavior. So I'd architect remote adapters as explicitly secondary and keep the core viewer genuinely local. [\[isomorphic-git.org\]](https://isomorphic-git.org/docs/en/next/quickstart)

### **And I would make v0 ridiculously small**

**v0.1**

* PWA  
* import/clone repo  
* persistent browser storage  
* file tree  
* text/blob viewer  
* Markdown  
* commit history  
* commit detail  
* diff  
* refs  
* offline

That's already useful.

Then:

**v0.2:** local search, syntax highlighting, blame, branch graph.

**v0.3:** edit \+ stage \+ commit.

**v0.4:** fetch/push/remotes.

**v0.5:** your weird shit. Commit conversations, semantic history, AI-generated repo maps, annotations stored *in the repo*, alternate projections of history, etc.

At that point "local-first GitHub" almost undersells it.

It's closer to a **portable Git workspace/browser where Git itself is the application storage format**. A repo stops being something you upload to a website to make comprehensible. The repo *is* the portable application state, and the PWA is just one lens onto it.

That design has teeth.

I think that observation changes the choice.

**GitTree has the correct deployment/input architecture. GitScope has much more of the application we actually want.** [Aditya Upadhyay](https://outlook.live.com/people/0/Aditya+Upadhyay?EntityRepresentationId=65486565-a2ff-8dd0-8bf0-d0ee080c4d7d)'s GitScope already has history/DAG, working-file editing, staging/committing, checkout guards, three-way merges, file history, attribution, snapshots/replay, IndexedDB persistence, a service worker, and `isomorphic-git`. But its import path is ZIP-based and explicitly edits a browser copy rather than the original local folder. [\[aadi90392/...orkspaces.\]](https://github.com/aadi90392/gitscope)

Meanwhile GitTree already solved your key requirement: from the **hosted static site**, `Local Folder` opens a repository directly from disk using the File System Access API, with `isomorphic-git` reading it in-browser. [\[stixez/git...wing graph\]](https://github.com/stixez/gittree)

### **My pick: contribute to GitScope**

Don't build another viewer.

The first contribution I'd propose is basically:

> **Add GitTree-style File System Access API repositories as a GitScope workspace backend.**

Conceptually:

GitScope today  
 	│  
 	├── LightningFS / IndexedDB  
 	│   	├── bundled experiment  
 	│   	└── imported .git ZIP  
 	│  
 	└── Git engine / features  
GitScope after contribution  
 	│  
 	├── WorkspaceBackend  
 	│   	├── IndexedDBWorkspace  
 	│   	└── LocalDirectoryWorkspace  ← new  
 	│  
 	└── existing GitScope features

The nice part is that this is **not speculative browser technology**. GitTree already demonstrates that the hosted-app → folder picker → real `.git` directory → `isomorphic-git` chain works in Chrome/Edge. Retrace independently uses the same basic combination, File System Access API \+ `isomorphic-git`, and runs Git parsing in a Web Worker. [\[stixez/git...wing graph\]](https://github.com/stixez/gittree) [\[afzanlearn...o timeline\]](https://github.com/afzanlearns/Retrace)

That makes this much more attractive than starting over.

### **Why not the others?**

**GitTree:** excellent substrate, wrong product boundary. It explicitly says it's a **read-only explorer by design** and commit/push/pull are out of scope. We'd immediately be fighting the project's intended scope. [\[stixez/git...wing graph\]](https://github.com/stixez/gittree)

**Retrace:** also has precisely the local-folder plumbing we need, but its product is intentionally about scrubbing history, comparing commits and replaying project evolution. [\[afzanlearn...o timeline\]](https://github.com/afzanlearns/Retrace)

**GitLocal:** by far the most mature-looking general repository browser of these. It has file viewing, editing, search, branch switching, document renderers, a terminal, repository status, etc. But its architecture intentionally has a Node server and shells out to installed Git. That's the architectural boundary we'd specifically be trying to remove. [\[ehud-am/gi...builders.\]](https://github.com/ehud-am/gitlocal)

**GitScope:** already wants to be a *workspace*, already uses `isomorphic-git`, already runs Git in a Web Worker, already persists offline, and already has serious mutation semantics. Its missing piece is almost comically aligned with what you just discovered:**"Open Folder."** [\[aadi90392/...orkspaces.\]](https://github.com/aadi90392/gitscope)

So yes, I'd fork/contribute rather than create Project Number 847\.

And I'd make the initial PR deliberately boring:

**`feat: open local Git repositories using File System Access API`**

Not “turn GitScope into local-first GitHub.” Get the filesystem backend abstraction accepted first. Once that exists, most of the interesting GitHub-like browsing work becomes incremental rather than architectural.

Given how you build, this also looks like the sort of contribution where you could steal the *proven architectural idea* from GitTree/Retrace, implement it cleanly in GitScope, and very quickly find out whether upstream is receptive.

Yeah. That could make the “hosted static app” story substantially cleaner.

The architecture I'd test is:

`PWA → repo-scoped proxy → Git remote`

The proxy doesn't need to understand your application. It just needs to relay the Git HTTP traffic and add the browser-facing CORS behavior. [AWS](https://outlook.live.com/people/0/AWS?EntityRepresentationId=b350325a-c50d-8ee5-bc7a-9d9c8496949b)'s HTTP API can provide CORS/preflight handling itself, including automatically answering `OPTIONS` requests. [\[docs.aws.amazon.com\]](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-cors.html)

For larger Git responses, Lambda/API Gateway now also supports response streaming. AWS documents streamed Lambda responses up to **200 MB**, versus **6 MB** for buffered responses. [\[docs.aws.amazon.com\]](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html)

What I particularly like is making it **repo-scoped rather than an open CORS proxy**:

[https\://gitproxy.example/r/{repo-id}/](https://gitproxy.example/r/%7Brepo-id%7D/)...  
                       	│  
                       	└→ fixed upstream remote

So configuration establishes something conceptually like:

repo-id \= AwsAgent  
upstream \= \<specific git remote\>  
allowed-origin \= [https\://your-pwa.example](https://your-pwa.example/)  
permissions \= read-only

The browser never gets:

`proxy?url=<arbitrary internet URL>`

which would turn the thing into a generic SSRF/proxy service.

You could potentially make the cheap version **Lambda Function URL → Lambda → upstream** rather than even involving API Gateway. Function URLs have native configuration for allowed origins, methods, headers, credentials, exposed headers, and preflight cache lifetime. [\[docs.aws.amazon.com\]](https://docs.aws.amazon.com/lambda/latest/api/API_Cors.md)

The interesting consequence is that **GitScope wouldn't need to own remote infrastructure**.

It could support adapters roughly like:

* local folder → File System Access API  
* browser repo → IndexedDB/OPFS  
* CORS-compatible remote → direct HTTP  
* incompatible remote → user-configured proxy

And the last could eventually have a button like **Deploy Git proxy to AWS**, producing something tiny and repo-scoped.

That preserves the local-first boundary nicely:

> **The PWA owns the Git client. AWS only supplies the missing browser/network bridge.**

It isn't quietly turning into “GitHub, except our backend is Lambda.”

And yes, your “AWS HTTP management logic” thought is relevant: API Gateway HTTP APIs can own CORS rather than requiring Lambda to manufacture those headers, and AWS has an official API Gateway → Lambda HTTP API pattern. [\[github.com\]](https://github.com/aws-samples/serverless-patterns/tree/main/apigw-http-api-lambda), [\[docs.aws.amazon.com\]](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-cors.html)

I'd actually treat **local-folder support \+ pluggable Git transport/proxy** as the two compelling upstream contributions. Together they remove the two big reasons a pure PWA Git workspace normally has to retreat back to localhost/server architecture.

Ah, yes. **Personal deployment, public utility.**

You’re not saying “everyone gets their own private proxy.” You’re saying:

> **The project does not socialize the bandwidth bill. Whoever publishes/operates an instance decides whose Git traffic they subsidize.**

So you can self-publish:

your hosted PWA  
  	│  
  	├── local repos ─────────→ browser only  
  	│  
  	├── direct-capable remote → remote  
  	│  
  	└── proxied remote ──────→ your Lambda  
                              	↑  
                          	you pay for this

But the whole application, including the Lambda/Terraform, is open source. Someone can publish another instance for their company, friends, open-source community, whatever, and decide how permissive their proxy is.

That's actually a better boundary than “BYO proxy.” **Deployment defines the trust/cost domain.**

It also avoids the wonderfully stupid outcome of building an open-source local-first alternative and then personally paying the egress bill for everybody accessing [GitHub](https://outlook.live.com/people/0/GitHub?EntityRepresentationId=5db1f14e-5300-8504-8830-c107ed6badf9). 😄

I'd probably make **proxy policy a deployment concern**, not application logic: the PWA knows *a proxy exists*; the deployed proxy decides what origins/users/repos/upstreams it's willing to relay.

[stixez/gittree: Browser-based, interactive git history visualizer that renders your repository as a dark, glowing graph](https://github.com/stixez/gittree)   
[SimiaCryptus/gitscope: Local-first visual Git debugger: real commit graphs, three-way conflict resolution, repository snapshots and offline workspaces.](https://github.com/SimiaCryptus/gitscope)   
