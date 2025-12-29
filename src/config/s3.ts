import { S3Client } from "@aws-sdk/client-s3";

let _s3: S3Client | null = null;

export function getS3Client() {
  if (_s3) return _s3;

  const endpoint = process.env.S3_ENDPOINT!;
  const region = process.env.S3_REGION || "us-east-1";
  const accessKeyId = process.env.S3_ACCESS_KEY!;
  const secretAccessKey = process.env.S3_SECRET_KEY!;
  const forcePathStyle = (process.env.S3_FORCE_PATH_STYLE || "true") === "true";

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error("Missing env: S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY");
  }

  _s3 = new S3Client({
    region,
    endpoint,
    forcePathStyle, // MinIO umumnya butuh ini
    credentials: { accessKeyId, secretAccessKey },
  });

  return _s3;
}

export function getS3Bucket() {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) throw new Error("Missing env: S3_BUCKET");
  return bucket;
}
