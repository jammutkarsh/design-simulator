import type { SystemComponent } from "@/types/component";

/**
 * Common/generic names for the catalog, keyed by component id. Search matches
 * against these so candidates can think in interview vocabulary ("Redis",
 * "Kafka", "SQL") while the palette teaches which AWS service offers what.
 * Concept ids already live on each component (`concept`), so only product
 * names and everyday synonyms live here.
 */
export const SEARCH_ALIASES: Record<string, string[]> = {
  route53: ["dns", "domain", "domain name", "routing"],
  cloudfront: ["cdn", "content delivery", "content delivery network", "edge"],
  alb: ["load balancer", "application load balancer", "elb"],
  nlb: ["network load balancer", "tcp load balancer"],
  "api-gateway": ["api", "gateway", "rest api", "http api", "api management"],
  vpc: ["network", "virtual private cloud", "subnets", "networking"],
  "nat-gateway": ["nat", "internet gateway"],
  privatelink: ["private link", "vpc endpoint"],
  "global-accelerator": ["anycast", "global routing"],
  "transit-gateway": ["transit", "network hub"],
  "direct-connect": ["dedicated connection", "on-prem", "hybrid"],
  ec2: ["vm", "virtual machine", "server", "compute", "instances", "virtual servers"],
  lambda: ["functions", "serverless", "faas", "function as a service"],
  fargate: ["serverless containers", "serverless compute"],
  batch: ["batch jobs", "batch processing", "job queue"],
  "app-runner": ["paas", "web apps", "container app"],
  beanstalk: ["elastic beanstalk", "paas", "managed apps"],
  lightsail: ["vps", "simple hosting"],
  "auto-scaling": ["scaling", "scale in", "scale out", "capacity"],
  amplify: ["frontend hosting", "fullstack", "web hosting"],
  ecs: ["containers", "docker", "container orchestration"],
  eks: ["kubernetes", "k8s"],
  ecr: ["container registry", "docker registry", "image registry"],
  rds: ["sql", "relational", "postgres", "mysql", "postgresql", "database", "managed database"],
  aurora: ["sql", "relational", "postgres", "mysql", "serverless sql"],
  dynamodb: ["nosql", "key-value", "key value", "document store", "dynamo"],
  elasticache: ["redis", "memcached", "in-memory", "in memory", "cache"],
  documentdb: ["mongodb", "mongo", "json database"],
  neptune: ["graph", "graph database"],
  timestream: ["time series", "time-series", "tsdb"],
  s3: ["object storage", "storage", "buckets", "blob storage", "files"],
  efs: ["file storage", "nfs", "shared filesystem", "network file system"],
  fsx: ["file server", "lustre", "windows files"],
  backup: ["backups", "snapshots", "disaster recovery"],
  sqs: ["queue", "message queue", "task queue", "fifo"],
  sns: ["notifications", "topics", "pubsub", "publish subscribe", "push", "sms", "fanout"],
  eventbridge: ["event bus", "events", "pubsub", "publish subscribe", "rules"],
  "eventbridge-scheduler": ["scheduler", "cron", "cron job", "scheduled tasks"],
  "step-functions": ["workflow", "state machine", "orchestration"],
  appsync: ["graphql", "websocket", "realtime", "real-time api"],
  "app-mesh": ["service mesh", "sidecar"],
  mq: ["rabbitmq", "activemq", "message broker", "broker"],
  ses: ["email", "transactional email", "smtp"],
  "iot-core": ["iot", "devices", "mqtt", "sensors"],
  kinesis: ["stream", "streaming", "data stream", "real-time data"],
  firehose: ["ingestion", "etl", "data delivery"],
  msk: ["kafka", "event streaming", "stream"],
  opensearch: ["elasticsearch", "search", "full-text", "full text search"],
  redshift: ["data warehouse", "olap", "analytics database"],
  athena: ["sql on s3", "serverless query", "query"],
  glue: ["etl", "data catalog", "data pipeline"],
  emr: ["hadoop", "spark", "mapreduce", "big data"],
  waf: ["firewall", "web firewall", "rate limiting", "attack protection"],
  cognito: ["auth", "authentication", "login", "identity", "user pool", "sso"],
  iam: ["permissions", "roles", "policies", "identity"],
  "secrets-manager": ["secrets", "credentials", "passwords", "api keys"],
  kms: ["encryption", "keys", "crypto", "key management"],
  shield: ["ddos", "ddos protection"],
  acm: ["certificates", "tls", "ssl", "https"],
  cloudwatch: ["monitoring", "metrics", "logs", "alarms", "dashboards", "observability"],
  xray: ["tracing", "distributed tracing", "traces"],
  "cloud-map": ["service discovery", "dns discovery"],
  appconfig: ["feature flags", "configuration", "config"],
  cloudtrail: ["audit", "audit logs", "governance", "activity log"],
  "systems-manager": ["ssm", "operations", "patching", "run commands"],
  organizations: ["multi-account", "accounts", "billing accounts"],
  bedrock: ["llm", "ai", "foundation models", "genai", "generative ai"],
  sagemaker: ["machine learning", "ml", "training", "models"],
  rekognition: ["image recognition", "computer vision", "vision", "face detection"],
  textract: ["ocr", "document extraction", "pdf parsing"],
  mediaconvert: ["transcoding", "video processing", "encoding"],
  codepipeline: ["ci cd", "ci/cd", "pipeline", "continuous delivery"],
  codebuild: ["build", "ci", "build server", "compilation"],
  codedeploy: ["deploy", "deployment", "cd", "release"],
  "circuit-breaker": ["breaker", "fault tolerance", "failure isolation"],
  "id-generator": ["kgs", "key generation", "snowflake", "uuid", "ids"],
  "sharded-counter": ["counter", "hot partition", "increment"],
  "distributed-lock": ["lock", "locking", "mutex", "leader lock"],
  "coordination-service": ["zookeeper", "coordination", "leader election"],
  "geospatial-index": ["geo", "geohash", "quadtree", "location index", "spatial"],
  "reverse-proxy": ["nginx", "proxy", "forwarding"],
  "origin-shield": ["origin", "cache shield", "origin protection"],
  "vector-db": ["vector", "embeddings", "similarity search", "semantic search"],
};

/** Everything a component should match on, lowercased for search. */
export function componentSearchText(c: SystemComponent): string {
  return [
    c.label,
    c.awsService ?? "",
    c.concept ?? "",
    c.description ?? "",
    ...(SEARCH_ALIASES[c.id] ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** Case-insensitive match against label, product name, concept, and aliases. */
export function componentMatchesQuery(c: SystemComponent, query: string): boolean {
  const q = query.toLowerCase().trim();
  if (q === "") return true;
  return componentSearchText(c).includes(q);
}
