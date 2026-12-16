import {
    S3Client, HeadBucketCommand, CreateBucketCommand, PutBucketPolicyCommand,
    PutObjectCommand, DeleteObjectCommand
} from '@aws-sdk/client-s3';

let client: S3Client | undefined;

function connection() {
    const { S3_ENDPOINT: endpoint, S3_ACCESS_KEY: accessKeyId, S3_SECRET_KEY: secretAccessKey } = process.env;
    if (!endpoint || !accessKeyId || !secretAccessKey) throw new Error('Missing S3 configuration');
    return client ??= new S3Client({
        endpoint, region: process.env.S3_REGION || 'us-east-1', forcePathStyle: true,
        credentials: { accessKeyId, secretAccessKey }, maxAttempts: 1,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        requestHandler: { connectionTimeout: 2500, requestTimeout: 12000, throwOnRequestTimeout: true }
    });
}

export function publicUrl(key: string) {
    const base = process.env.S3_PUBLIC_URL;
    if (!base) throw new Error('Missing S3_PUBLIC_URL');
    return base.replace(/\/+$/, '') + '/' + key.split('/').map(encodeURIComponent).join('/');
}

export async function initializeBucket(bucket: string, prefix: string) {
    const s3 = connection();
    const params = { Bucket: bucket };
    try {
        await s3.send(new HeadBucketCommand(params));
    } catch (error: any) {
        if (error.$metadata?.httpStatusCode !== 404) throw error;
        try {
            await s3.send(new CreateBucketCommand(params));
        } catch (conflict: any) {
            if (conflict.name !== 'BucketAlreadyOwnedByYou') throw conflict;
        }
    }
    await s3.send(new PutBucketPolicyCommand({
        ...params, Policy: JSON.stringify({
            Version: '2012-10-17',
            Statement: [{
                Effect: 'Allow', Principal: { AWS: ['*'] }, Action: ['s3:GetObject'],
                Resource: ['arn:aws:s3:::' + bucket + '/' + prefix + '*']
            }]
        })
    }));
}

export async function putObject(bucket: string, key: string, bytes: Buffer, contentType: string) {
    await connection().send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: bytes, ContentType: contentType, IfNoneMatch: '*'
    }), { abortSignal: AbortSignal.timeout(15000) });
}

export async function deleteObject(bucket: string, key: string) {
    await connection().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(5000) });
}
