import { describe, it, expect, beforeEach } from "vitest";
import { useSavedDesignsStore, type SerializedComponentData } from "@/store/savedDesignsStore";
import { useCanvasStore } from "@/store/canvasStore";

/**
 * importDesign is the only place this app parses input it did not produce.
 * It must reject malformed files with a reason rather than throwing or, worse,
 * half-loading a broken canvas.
 */
const s = () => useSavedDesignsStore.getState();

const validDesign = {
  schemaVersion: 1,
  name: "Test design",
  problemId: "url-shortener",
  nodes: [
    {
      id: "n1",
      type: "component",
      position: { x: 0, y: 0 },
      data: {
        componentId: "ec2",
        label: "EC2",
        icon: "Server",
        category: "compute",
        replicas: 1,
        maxQPS: 5000,
        latencyMs: 20,
        scalable: true,
      },
    },
  ],
  edges: [],
  strokes: [],
};

beforeEach(() => {
  useSavedDesignsStore.setState({ designs: [] });
  useCanvasStore.setState({ nodes: [], edges: [] });
});

describe("importDesign", () => {
  it("accepts a well-formed design", () => {
    expect(s().importDesign(JSON.stringify(validDesign)).ok).toBe(true);
    expect(s().designs).toHaveLength(1);
  });

  it("keeps every node's config — losing it resets instance sizes on round trip", () => {
    const withConfig = {
      ...validDesign,
      nodes: [
        {
          ...validDesign.nodes[0],
          data: {
            ...validDesign.nodes[0].data,
            config: { size: "m5.4xlarge", multiAz: true, readReplicas: 2 },
          },
        },
      ],
    };
    expect(s().importDesign(JSON.stringify(withConfig)).ok).toBe(true);
    const imported = s().designs[0].nodes[0].data as { config?: unknown };
    expect(imported.config).toEqual({ size: "m5.4xlarge", multiAz: true, readReplicas: 2 });
  });

  it("drops non-primitive config values from untrusted input", () => {
    const withJunk = {
      ...validDesign,
      nodes: [
        {
          ...validDesign.nodes[0],
          data: {
            ...validDesign.nodes[0].data,
            config: { size: "m5.large", nested: { nope: true }, list: [1], fn: null, keep: 7 },
          },
        },
      ],
    };
    expect(s().importDesign(JSON.stringify(withJunk)).ok).toBe(true);
    const imported = s().designs[0].nodes[0].data as { config?: unknown };
    expect(imported.config).toEqual({ size: "m5.large", keep: 7 });
  });

  it("rejects malformed JSON with a reason, not an exception", () => {
    const r = s().importDesign("{ not json");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBeTruthy();
    expect(s().designs).toHaveLength(0);
  });

  it.each([
    ["null", "null"],
    ["a bare array", "[]"],
    ["a string", '"hello"'],
    ["a number", "42"],
    ["an empty object", "{}"],
    ["nodes not an array", JSON.stringify({ ...validDesign, nodes: "nope" })],
    ["edges not an array", JSON.stringify({ ...validDesign, edges: 7 })],
  ])("rejects %s", (_label, payload) => {
    expect(s().importDesign(payload).ok).toBe(false);
    expect(s().designs).toHaveLength(0);
  });

  it("does not throw on deeply malformed node entries", () => {
    const junk = JSON.stringify({ ...validDesign, nodes: [null, 5, { id: 1 }] });
    expect(() => s().importDesign(junk)).not.toThrow();
  });

  it("leaves the canvas untouched when an import is rejected", () => {
    s().importDesign("{ broken");
    expect(useCanvasStore.getState().nodes).toHaveLength(0);
  });
});

describe("designs open as tabs", () => {
  const seed = (nodes: unknown[] = []) =>
    useCanvasStore.setState({
      nodes,
      edges: [],
      tabs: [{ id: "my-design", label: "My Design", nodes: [], edges: [] }],
      activeTabId: "my-design",
      history: [],
      future: [],
      isDragging: false,
    } as never);

  it("loadDesign opens the design in its own titled tab, leaving My Design untouched", () => {
    useSavedDesignsStore.setState({ designs: [] });
    seed([{ id: "n1", type: "component", position: { x: 0, y: 0 }, data: { componentId: "ec2" } }]);
    const id = s().saveDesign("File A");

    // Simulate working elsewhere, then load.
    seed([]);
    s().loadDesign(id);

    const canvas = useCanvasStore.getState();
    expect(canvas.tabs.some((t) => t.id === id)).toBe(true);
    expect(canvas.tabs.find((t) => t.id === id)?.label).toBe("File A");
    expect(canvas.activeTabId).toBe(id);
    expect(canvas.tabs.find((t) => t.id === "my-design")?.nodes).toEqual([]);
  });

  it("re-loading the same design switches to its tab instead of adding another", () => {
    useSavedDesignsStore.setState({ designs: [] });
    seed([{ id: "n1", type: "component", position: { x: 0, y: 0 }, data: { componentId: "ec2" } }]);
    const id = s().saveDesign("File A");

    seed([]);
    s().loadDesign(id);
    s().loadDesign(id); // again — must not clobber or duplicate

    const canvas = useCanvasStore.getState();
    expect(canvas.tabs.filter((t) => t.id === id)).toHaveLength(1);
    expect(canvas.activeTabId).toBe(id);
  });

  it("saveDesign returns the id it created", () => {
    useSavedDesignsStore.setState({ designs: [] });
    seed([]);
    const id = s().saveDesign("File B");
    expect(typeof id).toBe("string");
    expect(s().designs[0].id).toBe(id);
  });

  it("updateDesign writes the canvas back into the existing record", () => {
    useSavedDesignsStore.setState({ designs: [] });
    seed([{ id: "n1", type: "component", position: { x: 0, y: 0 }, data: { componentId: "ec2" } }]);
    const id = s().saveDesign("File C");

    seed([{ id: "n2", type: "component", position: { x: 5, y: 5 }, data: { componentId: "rds" } }]);
    const ok = s().updateDesign(id);

    expect(ok).toBe(true);
    expect(s().designs).toHaveLength(1); // updated in place, no copy
    expect(s().designs[0].name).toBe("File C");
    expect((s().designs[0].nodes[0].data as SerializedComponentData).componentId).toBe("rds");
  });

  it("updateDesign returns false for an unknown id", () => {
    useSavedDesignsStore.setState({ designs: [] });
    seed([]);
    expect(s().updateDesign("nope")).toBe(false);
  });
});

describe("save and load", () => {
  it("round-trips a design through save then load", () => {
    useCanvasStore.setState({
      nodes: [
        {
          id: "n1",
          type: "component",
          position: { x: 10, y: 20 },
          data: {
            componentId: "ec2",
            label: "EC2",
            icon: "Server",
            category: "compute",
            replicas: 4,
            maxQPS: 5000,
            latencyMs: 20,
            scalable: true,
            config: { size: "m5.4xlarge" },
          },
        },
      ] as never,
      edges: [],
    });
    s().saveDesign("My design");
    expect(s().designs).toHaveLength(1);

    useCanvasStore.setState({ nodes: [], edges: [] });
    s().loadDesign(s().designs[0].id);

    const restored = useCanvasStore.getState().nodes[0];
    expect(restored.position).toEqual({ x: 10, y: 20 });
    // Config must survive the round trip, or instance sizing is silently lost.
    expect((restored.data as { config?: unknown }).config).toEqual({ size: "m5.4xlarge" });
    expect((restored.data as { replicas: number }).replicas).toBe(4);
  });

  it("ignores a load for an id that does not exist", () => {
    expect(() => s().loadDesign("nope")).not.toThrow();
  });
});
