import { describe, it, expect, beforeEach } from "vitest";
import { useSimulationStore } from "@/store/simulationStore";
import { useCanvasStore } from "@/store/canvasStore";
import { deriveCapacity } from "@/data/serviceConfig";

describe("simulation store", () => {
  beforeEach(() => {
    useSimulationStore.setState({
      config: { requestsPerSec: 25000, scenario: "spike", autoscaling: false, retryRate: 0.5, readRatio: 0.7 },
      result: { nodeMetrics: new Map(), totalLatencyMs: 1, bottleneckNodes: [], throughput: 1, timestamp: 1, warnings: [], series: [], scenario: "spike", retryStorm: false },
      scoreResult: { total: 10, categories: [], verdict: "x", verdictColor: "#000", summary: "" },
      showScore: true,
      isRunning: false,
    });
  });

  it("clearResults drops stale metrics but keeps the user's config", () => {
    useSimulationStore.getState().clearResults();
    const s = useSimulationStore.getState();
    expect(s.result).toBeNull();
    expect(s.scoreResult).toBeNull();
    expect(s.config.requestsPerSec).toBe(25000);
    expect(s.config.scenario).toBe("spike");
  });

  it("reset clears everything including config", () => {
    useSimulationStore.getState().reset();
    expect(useSimulationStore.getState().config.requestsPerSec).toBe(10000);
  });
});

describe("canvas edits vs simulation config", () => {
  beforeEach(() => {
    useSimulationStore.setState({
      config: { requestsPerSec: 42000, scenario: "ramp", autoscaling: true, retryRate: 0, readRatio: 0.8 },
      result: { nodeMetrics: new Map(), totalLatencyMs: 1, bottleneckNodes: [], throughput: 1, timestamp: 1, warnings: [], series: [], scenario: "ramp", retryStorm: false },
      scoreResult: null,
      showScore: false,
      isRunning: false,
    });
    useCanvasStore.setState({
      nodes: [
        {
          id: "n1",
          type: "component",
          position: { x: 0, y: 0 },
          data: {
            componentId: "elasticache",
            label: "ElastiCache",
            icon: "Zap",
            category: "database",
            replicas: 1,
            maxQPS: 100000,
            latencyMs: 1,
            scalable: true,
          },
        },
      ],
      edges: [],
      selectedNodeId: null,
      selectedEdgeId: null,
      tabs: [{ id: "my-design", label: "My Design", nodes: [], edges: [] }],
      activeTabId: "my-design",
      history: [],
      future: [],
    } as never);
  });

  it("changing a node's instance updates its RPS in node data", () => {
    const capacity = deriveCapacity("elasticache", { size: "cache.r6g.xlarge" });
    useCanvasStore.getState().updateNodeData("n1", {
      config: { size: "cache.r6g.xlarge" },
      maxQPS: capacity.maxQPS,
      latencyMs: capacity.latencyMs,
    });
    const node = useCanvasStore.getState().nodes[0];
    expect((node.data as { maxQPS: number }).maxQPS).toBe(200000);
    expect(capacity.maxQPS).toBe(200000);
  });

  it("capacity edits clear stale results but keep the simulation config", () => {
    useCanvasStore.getState().updateNodeData("n1", { maxQPS: 123456 });
    expect(useSimulationStore.getState().result).toBeNull();
    expect(useSimulationStore.getState().config.requestsPerSec).toBe(42000);
  });
});
