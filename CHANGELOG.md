# Changelog

## [3.1.0](https://github.com/bouob/discord-mcp/compare/discord-mcp-v3.0.0...discord-mcp-v3.1.0) (2026-12-24)


### Features

* **discord-mcp:** sync updates 2026-12-24 (3) ([49276fd](https://github.com/bouob/discord-mcp/commit/49276fd14bf68a01b5af96d2922351f60799f3a5))
* **discord-mcp:** upload files and send array queries in Code Mode ([094bca6](https://github.com/bouob/discord-mcp/commit/094bca680f1460b8d99869c4ba5b2a698595c5db))


### Bug Fixes

* **discord-mcp:** apply category scope to webhook writes ([8cf4289](https://github.com/bouob/discord-mcp/commit/8cf4289b9eb38c7d9b5050d06ab808933d4f8fda))
* **discord-mcp:** build with newer Node type definitions ([4842641](https://github.com/bouob/discord-mcp/commit/48426417614a77a449710f791df630246479424d))
* **discord-mcp:** pass hybrid arguments by name instead of caller order ([39222f3](https://github.com/bouob/discord-mcp/commit/39222f30e86b8535caef4b282efa601e2976c8b7))

## [3.0.0](https://github.com/bouob/discord-mcp/compare/discord-mcp-v2.2.0...discord-mcp-v3.0.0) (2026-12-24)


### ⚠ BREAKING CHANGES

* **discord-mcp:** remove the HTTP and SSE transports

### Features

* **discord-mcp:** add Code Mode guidance and recipes to the agent skill ([643474d](https://github.com/bouob/discord-mcp/commit/643474d2992ae256d1a71331150174a8b9478b55))
* **discord-mcp:** add files.export host function for Code Mode ([668a65d](https://github.com/bouob/discord-mcp/commit/668a65d20bf7924858fc432cdee813c0e744fe80))
* **discord-mcp:** add voice.speak text-to-speech with Windows SAPI ([affb86f](https://github.com/bouob/discord-mcp/commit/affb86f3c2cfa52f6b08369a958c580d0a04d9dd))
* **discord-mcp:** remove the HTTP and SSE transports ([3427d78](https://github.com/bouob/discord-mcp/commit/3427d784b4e22e2560b44ea93254979af009f5fe))
* **discord-mcp:** restore voice with DAVE support and real volume control ([b53239a](https://github.com/bouob/discord-mcp/commit/b53239afdf71d4cdc079f5143716b8c58d7899a9))
* **discord-mcp:** support MCP 2026-07-28 with SDK v2 and zod 4 ([8e923d7](https://github.com/bouob/discord-mcp/commit/8e923d7611a56e5998618b7c44a5205948370a38))
* **discord-mcp:** sync updates 2026-12-24 ([d57c40f](https://github.com/bouob/discord-mcp/commit/d57c40ff28e8de1bf2845314ed18f4a64239b776))
* **discord-mcp:** update Discord API spec to 2026-12-22 ([aaae0de](https://github.com/bouob/discord-mcp/commit/aaae0ded61f9932d5b9b817023e0b4a1810b1998))


### Bug Fixes

* **discord-mcp:** block SSRF and unguarded local reads in uploads, emojis and stickers ([b2ba2de](https://github.com/bouob/discord-mcp/commit/b2ba2de168f48be7c8a75dea9161c89e93b32bfb))
* **discord-mcp:** check roles and channels named only in the request body ([0582c2b](https://github.com/bouob/discord-mcp/commit/0582c2bf16b57d229d5531a3efe45cc22fbcfef3))
* **discord-mcp:** check upload paths lexically before touching the filesystem ([53ab64d](https://github.com/bouob/discord-mcp/commit/53ab64d7f2fdec4006846b9d46cd68beaafd720b))
* **discord-mcp:** stop dropping content and limit in hybrid mode ([c309788](https://github.com/bouob/discord-mcp/commit/c3097888f71a5a7f6bd47f84cf60f1d94ff22aab))
* **discord-mcp:** stop voice.play from handing raw URLs and paths to ffmpeg ([026a06c](https://github.com/bouob/discord-mcp/commit/026a06c497d0a34d5bd36748fae239fb84d1dace))

## [2.2.0](https://github.com/bouob/discord-mcp/compare/discord-mcp-v2.1.0...discord-mcp-v2.2.0) (2026-12-23)


### Features

* initial public release of discord-mcp ([35634bf](https://github.com/bouob/discord-mcp/commit/35634bfcf369983b8186a9f13054995687538499))


### Bug Fixes

* **discord-mcp:** stop dropping content and limit in hybrid mode ([94dacb3](https://github.com/bouob/discord-mcp/commit/94dacb386c9e384be3067043aa6d14e8d819fbc7))
* **discord-mcp:** stop dropping content and limit in hybrid mode ([bcb533e](https://github.com/bouob/discord-mcp/commit/bcb533e333932d8b9fb8148248d4582f6f6b75ba))
