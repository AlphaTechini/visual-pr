/**
 * Copyright 2026 AlphaTechini
 * Derived from GoogleCloudPlatform/devrel-demos (agents/repo-walkthrough, Apache 2.0)
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * OpenCode V2 server plugin entrypoint for Visual PR.
 * OpenCode provides `@opencode/plugin` at runtime when loading this package.
 */

import { Plugin, Skill } from "@opencode/plugin";
import { createVisualPrPlugin } from "./lib.mjs";

export default createVisualPrPlugin({ Plugin, Skill });
