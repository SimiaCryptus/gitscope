import "./polyfills";
import FS from "@isomorphic-git/lightning-fs";
import { Engine } from "./engine";
import { createDefaultRegistry } from "./fs/registry";
const engine = new Engine(new FS("gitscope-v1"), createDefaultRegistry(), {
  onProgress(progress) {
    self.postMessage({ type: "progress", progress });
  },
});
let chain = Promise.resolve();
self.onmessage = ({
  data,
}: {
  data: { id: number; method: string; args: any[] };
}) => {
  chain = chain.then(async () => {
    try {
      const result = await navigator.locks.request(
        "gitscope-repository-write",
        async () => {
          try {
            return await engine.run(data.method, data.args);
          } finally {
            await engine.flush();
          }
        },
      );
      self.postMessage({ id: data.id, result });
    } catch (e: any) {
      self.postMessage({ id: data.id, error: e.message || String(e) });
    }
  });
};
