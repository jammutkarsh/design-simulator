import { describe, it, expect } from "vitest";
import { runtimeCapacity, viewOf } from "@/data/nodeView";
import { deriveCapacity } from "@/data/serviceConfig";
import { testNode } from "@/engine/testFixtures";
import type { ComponentNodeData } from "@/store/canvasStore";

describe("runtimeCapacity", () => {
  it("derives from resolved config for catalog services, even when the snapshot is stale", () => {
    const node = testNode("a", "ec2", { config: { size: "m5.4xlarge" } });
    const derived = deriveCapacity("ec2", { size: "m5.4xlarge" }).maxQPS;
    // Simulate the dual-write desync: the snapshot says something else.
    const stale = { ...node.data, maxQPS: 1 } as ComponentNodeData;
    expect(runtimeCapacity(stale)).toBe(derived);
  });

  it("multiplies by replicas", () => {
    const node = testNode("a", "ec2", { replicas: 3 });
    expect(runtimeCapacity(node.data)).toBe(
      deriveCapacity("ec2", {}).maxQPS * 3,
    );
  });

  it("uses the snapshot for custom components, which have no schema", () => {
    const custom = {
      componentId: "custom",
      label: "Widget",
      icon: "Box",
      category: "compute",
      replicas: 2,
      maxQPS: 1234,
      latencyMs: 5,
      scalable: false,
    } as ComponentNodeData;
    expect(runtimeCapacity(custom)).toBe(2468);
  });

  it("ignores garbage snapshots for catalog services and clamps replicas", () => {
    const node = testNode("a", "ec2");
    const derived = deriveCapacity("ec2", {}).maxQPS;
    // A NaN snapshot cannot desync the simulator: config is the answer.
    expect(runtimeCapacity({ ...node.data, maxQPS: NaN })).toBe(derived);
    expect(runtimeCapacity({ ...node.data, replicas: -4 })).toBe(derived);
  });
});

describe("viewOf", () => {
  it("resolves legacy concept ids through the bridge", () => {
    const node = testNode("a", "ec2");
    const legacy = { ...node.data, componentId: "app-server" } as ComponentNodeData;
    expect(viewOf(legacy).resolvedId).toBe("ec2");
  });
});
