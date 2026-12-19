import os
import time
import boto3
from dotenv import load_dotenv

load_dotenv()

REGION = os.getenv("AWS_REGION", "ap-south-1")
BUCKET = os.getenv("S3_BUCKET_NAME")
TABLE = os.getenv("DYNAMODB_TABLE")
SNS_ARN = os.getenv("SNS_TOPIC_ARN")
PREFERRED_MODEL = os.getenv("BEDROCK_MODEL_ID", "global.amazon.nova-2-lite-v1:0")


def test_s3():
    s3 = boto3.client("s3", region_name=REGION)
    key = "healthcheck/ping.txt"
    s3.put_object(Bucket=BUCKET, Key=key, Body=b"DrishtiFog S3 OK", ContentType="text/plain")
    s3.generate_presigned_url("get_object", Params={"Bucket": BUCKET, "Key": key}, ExpiresIn=300)
    print(f"[OK] S3 working ({BUCKET}/{key})")


def test_dynamodb():
    ddb = boto3.resource("dynamodb", region_name=REGION).Table(TABLE)
    now = int(time.time())
    ddb.put_item(
        Item={
            "checkpoint_id": "healthcheck-00",
            "status": "OK",
            "updated_at": now,
            "expires_at": now + 3600,
        }
    )
    resp = ddb.get_item(Key={"checkpoint_id": "healthcheck-00"})
    assert "Item" in resp, "DynamoDB item not found!"
    print(f"[OK] DynamoDB working ({TABLE})")


def test_sns():
    sns = boto3.client("sns", region_name=REGION)
    attrs = sns.get_topic_attributes(TopicArn=SNS_ARN)
    assert "Attributes" in attrs
    print(f"[OK] SNS working ({SNS_ARN.split(':')[-1]})")


def test_bedrock():
    bedrock = boto3.client("bedrock-runtime", region_name=REGION)
    candidates = [
        PREFERRED_MODEL,
        "apac.amazon.nova-lite-v1:0",
        "amazon.nova-lite-v1:0",
    ]
    for model_id in dict.fromkeys(candidates):
        try:
            resp = bedrock.converse(
                modelId=model_id,
                messages=[{"role": "user", "content": [{"text": "Reply with exactly: DRISHTIFOG ONLINE"}]}],
                inferenceConfig={"maxTokens": 32, "temperature": 0.0},
            )
            reply = resp["output"]["message"]["content"][0]["text"].strip()
            print(f"[OK] Bedrock working! Model={model_id} -> {reply}")
            return
        except Exception as exc:
            print(f"[WARN] {model_id} skipped: {exc}")
    raise RuntimeError("No Bedrock Nova model responded.")


if __name__ == "__main__":
    print(f"Running DrishtiFog AWS checks in {REGION}...\n")
    test_s3()
    test_dynamodb()
    test_sns()
    test_bedrock()
    print("\nALL 4 AWS SERVICES READY!")
