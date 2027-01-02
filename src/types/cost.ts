/** Cost model types, shared by the estimate assembly and the per-service billing data. */

export type CostDimension =
  | "instances"
  | "provisioned"
  | "storage"
  | "requests"
  | "transfer";

export interface CostLine {
  nodeId: string;
  label: string;
  dimension: CostDimension;
  monthly: number;
  detail: string;
}
