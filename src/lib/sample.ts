const common = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => `  "feature_${String(from + i).padStart(2, "0")}": ${i % 3 ? "true" : "false"},`);

const head = ["{", '  "service": "checkout-api",'];
const tail = ['  "owner": "payments-team",', '  "notes": "Cấu hình dùng chung cho môi trường production, vui lòng kiểm tra kỹ trước khi triển khai để tránh gián đoạn thanh toán của khách hàng."', "}"];

export const sampleLeft = [
  ...head,
  '  "version": "2.4.1",',
  '  "region": "ap-southeast-1",',
  '  "replicas": 3,',
  ...common(1, 13),
  '  "timeoutMs": 3000,',
  '  "retries": 2,',
  '  "legacyGateway": "v1",',
  ...common(13, 27),
  '  "logLevel": "debug",',
  '  "currency": "VND",',
  ...common(27, 35),
  ...tail,
].join("\n");

export const sampleRight = [
  ...head,
  '  "version": "2.5.0",',
  '  "region": "ap-southeast-1",',
  '  "replicas": 5,',
  ...common(1, 13),
  '  "timeoutMs": 5000,',
  '  "retries": 2,',
  ...common(13, 27),
  '  "logLevel": "info",',
  '  "currency": "VND",',
  '  "tracing": {',
  '    "enabled": true,',
  '    "sampleRate": 0.25',
  "  },",
  ...common(27, 35),
  ...tail.slice(0, 1),
  tail[1].replace("kiểm tra kỹ", "rà soát cẩn thận"),
  "}",
].join("\n");
