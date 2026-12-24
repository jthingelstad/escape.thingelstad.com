// The CloudFormation templates for escape.thingelstad.com on S3 and CloudFront, written to
// infra/generated/ by `npm run infra:generate`. Three stacks, each deployed from this Mac as the
// cloud-engineer identity (`npm run infra -- <stack>`), never from CI:
//
//   certificate  the escape.thingelstad.com certificate, validated by a CNAME in the Route 53 zone
//                stack (projects-sysadmin config/dns-thingelstad-com-stack.yaml)
//   site         the bucket, the distribution, its function and redirect store, headers,
//                access logs
//   delivery     the role GitHub Actions assumes to publish a build (scripts/deploy-aws.mjs)
//
// Escaping Things shares the domain, not the publishing system: nothing in WT Builder or librarian-thing
// reads or writes these stacks, and the site is not in the sites strip.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { viewerRequestCode } from './viewer-request.mjs';

export const DOMAIN = 'escape.thingelstad.com';
const ref = (name) => ({ Ref: name });
const sub = (value) => ({ 'Fn::Sub': value });
const get = (name, field) => ({ 'Fn::GetAtt': [name, field] });
const custom = (a, b) => ({ 'Fn::If': ['CustomDomain', a, b] });
// AWS managed CachingOptimized: no cookies, headers or query strings in the key, so ?ref= variants share
// one cached copy; it honours the Cache-Control each object is uploaded with.
const CACHING_OPTIMIZED = '658327ea-f89d-4fab-a63d-7e88639e58f6';

// The Content-Security-Policy every response carries. Every page has a small inline script and the
// redirect pages are one, so scripts and styles keep 'unsafe-inline'; the policy names the hosts
// instead. Outside the site's own files: Tinylytics (script, widget scripts, counts), Leaflet from
// unpkg with OpenStreetMap's tiles (the map and trip pages), d3 and the atlas files from jsDelivr (the
// stats page), Google Fonts, and Pagefind's WebAssembly. No frames, no plugins, forms only to the site.
// tests/e2e/built-site.cjs fails when a built page loads from a host that is not here.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://tinylytics.app https://unpkg.com https://cdn.jsdelivr.net 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
  "img-src 'self' data: https://tile.openstreetmap.org https://unpkg.com",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' https://tinylytics.app https://cdn.jsdelivr.net",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');

const template = (Description, Resources, Outputs, extra = {}) => ({
  AWSTemplateFormatVersion: '2010-09-09',
  Description,
  ...extra,
  Resources,
  Outputs
});
const output = (Value) => ({ Value });

export const certificate = template(
  `${DOMAIN} HTTPS certificate - external DNS validation`,
  {
    Certificate: {
      Type: 'AWS::CertificateManager::Certificate',
      Properties: { DomainName: DOMAIN, ValidationMethod: 'DNS' }
    }
  },
  { CertificateArn: output(ref('Certificate')) }
);

export const site = template(
  `${DOMAIN} static site - Escaping Things, outside the publishing system`,
  {
    // Versioned, so an object a deploy deletes or overwrites can be restored.
    SiteBucket: {
      Type: 'AWS::S3::Bucket',
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
      Properties: {
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true
        },
        BucketEncryption: {
          ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }]
        },
        OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] },
        VersioningConfiguration: { Status: 'Enabled' },
        LifecycleConfiguration: {
          Rules: [{ Id: 'old-versions', Status: 'Enabled', NoncurrentVersionExpiration: { NoncurrentDays: 90 } }]
        }
      }
    },
    SitePolicy: {
      Type: 'AWS::S3::BucketPolicy',
      Properties: {
        Bucket: ref('SiteBucket'),
        PolicyDocument: {
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Principal: { Service: 'cloudfront.amazonaws.com' },
              Action: 's3:GetObject',
              Resource: sub('${SiteBucket.Arn}/*'),
              Condition: {
                StringEquals: {
                  'AWS:SourceArn': sub('arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${Distribution}')
                }
              }
            }
          ]
        }
      }
    },
    OriginAccess: {
      Type: 'AWS::CloudFront::OriginAccessControl',
      Properties: {
        OriginAccessControlConfig: {
          Name: sub('${AWS::StackName}-s3'),
          OriginAccessControlOriginType: 's3',
          SigningBehavior: 'always',
          SigningProtocol: 'sigv4'
        }
      }
    },
    // Filled by each deploy from the build's _redirects.json (the legacy room routes); see viewer-request.mjs.
    Redirects: {
      Type: 'AWS::CloudFront::KeyValueStore',
      Properties: {
        Name: sub('${AWS::StackName}-redirects'),
        Comment: 'Redirect paths to their targets, written by each deploy from the build'
      }
    },
    ViewerRequest: {
      Type: 'AWS::CloudFront::Function',
      Properties: {
        Name: sub('${AWS::StackName}-viewer-request'),
        AutoPublish: true,
        FunctionConfig: {
          Comment: 'Redirects as 301s, the slash form, and index.html for directory URLs',
          Runtime: 'cloudfront-js-2.0',
          KeyValueStoreAssociations: [{ KeyValueStoreARN: get('Redirects', 'Arn') }]
        },
        FunctionCode: viewerRequestCode
      }
    },
    // GitHub Pages, the host until 2026-10-26, answered every file with Access-Control-Allow-Origin: *,
    // so this keeps that for the feeds and JSON a reader or tool may fetch from another site, and adds
    // the security headers.
    Headers: {
      Type: 'AWS::CloudFront::ResponseHeadersPolicy',
      Properties: {
        ResponseHeadersPolicyConfig: {
          Name: sub('${AWS::StackName}-headers'),
          CorsConfig: {
            AccessControlAllowCredentials: false,
            AccessControlAllowHeaders: { Items: ['*'] },
            AccessControlAllowMethods: { Items: ['GET', 'HEAD'] },
            AccessControlAllowOrigins: { Items: ['*'] },
            OriginOverride: true
          },
          SecurityHeadersConfig: {
            ContentSecurityPolicy: { ContentSecurityPolicy: CONTENT_SECURITY_POLICY, Override: true },
            ContentTypeOptions: { Override: true },
            FrameOptions: { FrameOption: 'SAMEORIGIN', Override: true },
            ReferrerPolicy: { ReferrerPolicy: 'strict-origin-when-cross-origin', Override: true },
            StrictTransportSecurity: { AccessControlMaxAgeSec: 31536000, Override: true }
          }
        }
      }
    },
    Distribution: {
      Type: 'AWS::CloudFront::Distribution',
      Properties: {
        DistributionConfig: {
          Enabled: true,
          Comment: `${DOMAIN} - Escaping Things`,
          PriceClass: 'PriceClass_100',
          IPV6Enabled: true,
          HttpVersion: 'http2and3',
          // The shared web ACL from projects-sysadmin's edge-waf stack, counting only until tuned.
          WebACLId: { 'Fn::ImportValue': 'edge-waf-WebAclArn' },
          DefaultRootObject: 'index.html',
          Aliases: custom([DOMAIN], ref('AWS::NoValue')),
          ViewerCertificate: custom(
            { AcmCertificateArn: ref('CertificateArn'), SslSupportMethod: 'sni-only', MinimumProtocolVersion: 'TLSv1.2_2021' },
            { CloudFrontDefaultCertificate: true }
          ),
          Origins: [
            {
              Id: 'site',
              DomainName: get('SiteBucket', 'RegionalDomainName'),
              OriginAccessControlId: ref('OriginAccess'),
              S3OriginConfig: { OriginAccessIdentity: '' }
            }
          ],
          DefaultCacheBehavior: {
            TargetOriginId: 'site',
            ViewerProtocolPolicy: 'redirect-to-https',
            AllowedMethods: ['GET', 'HEAD', 'OPTIONS'],
            CachedMethods: ['GET', 'HEAD'],
            Compress: true,
            CachePolicyId: CACHING_OPTIMIZED,
            ResponseHeadersPolicyId: ref('Headers'),
            FunctionAssociations: [{ EventType: 'viewer-request', FunctionARN: get('ViewerRequest', 'FunctionARN') }]
          },
          // A missing object is a 403 from S3 behind OAC (no ListBucket). Both become the site's 404 page.
          CustomErrorResponses: [
            { ErrorCode: 403, ResponseCode: 404, ResponsePagePath: '/404.html', ErrorCachingMinTTL: 60 },
            { ErrorCode: 404, ResponseCode: 404, ResponsePagePath: '/404.html', ErrorCachingMinTTL: 60 }
          ]
        }
      }
    },
    // Access logs, the same shape as the other sites' (/weekly/web-access and its siblings): CloudFront's
    // standard logging into CloudWatch Logs, kept 24 months (731 days), with no client IP and no query string.
    AccessLogGroup: {
      Type: 'AWS::Logs::LogGroup',
      Properties: { LogGroupName: '/escape/web-access', RetentionInDays: 731 }
    },
    AccessLogSource: {
      Type: 'AWS::Logs::DeliverySource',
      Properties: {
        Name: 'escape-web-access',
        LogType: 'ACCESS_LOGS',
        ResourceArn: sub('arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${Distribution}')
      }
    },
    AccessLogDestination: {
      Type: 'AWS::Logs::DeliveryDestination',
      Properties: {
        Name: 'escape-web-access',
        DestinationResourceArn: get('AccessLogGroup', 'Arn'),
        OutputFormat: 'json'
      }
    },
    AccessLogDelivery: {
      Type: 'AWS::Logs::Delivery',
      DependsOn: 'AccessLogSource',
      Properties: {
        DeliverySourceName: 'escape-web-access',
        DeliveryDestinationArn: get('AccessLogDestination', 'Arn'),
        RecordFields: [
          'timestamp(ms)',
          'cs-method',
          'cs-uri-stem',
          'sc-status',
          'sc-bytes',
          'sc-range-start',
          'sc-range-end',
          'cs(User-Agent)',
          'x-edge-result-type'
        ]
      }
    }
  },
  {
    SiteBucket: output(ref('SiteBucket')),
    DistributionId: output(ref('Distribution')),
    CloudFrontDomain: output(get('Distribution', 'DomainName')),
    RedirectStoreArn: output(get('Redirects', 'Arn'))
  },
  {
    Parameters: { CertificateArn: { Type: 'String', Default: '' } },
    Conditions: { CustomDomain: { 'Fn::Not': [{ 'Fn::Equals': [ref('CertificateArn'), ''] }] } }
  }
);

// Application delivery only: publish a build into the bucket, refresh the redirect store, clear the
// cache. Infrastructure changes stay a separate, local deployment.
export const delivery = template(
  `${DOMAIN} GitHub application delivery - Escaping Things, outside the publishing system`,
  {
    DeploymentRole: {
      Type: 'AWS::IAM::Role',
      Properties: {
        AssumeRolePolicyDocument: {
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Principal: {
                Federated: sub('arn:${AWS::Partition}:iam::${AWS::AccountId}:oidc-provider/token.actions.githubusercontent.com')
              },
              Action: 'sts:AssumeRoleWithWebIdentity',
              Condition: {
                StringEquals: {
                  'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                  // GitHub's immutable subject (owner and repository ids) and the named form, main only.
                  'token.actions.githubusercontent.com:sub': [
                    'repo:jthingelstad@5351/escape.thingelstad.com@1155798741:ref:refs/heads/main',
                    'repo:jthingelstad/escape.thingelstad.com:ref:refs/heads/main'
                  ]
                }
              }
            }
          ]
        },
        Policies: [
          {
            PolicyName: 'ApplicationDelivery',
            PolicyDocument: {
              Version: '2012-10-17',
              Statement: [
                {
                  Effect: 'Allow',
                  Action: ['s3:ListBucket', 's3:GetBucketLocation'],
                  Resource: sub('arn:${AWS::Partition}:s3:::${SiteBucket}')
                },
                {
                  // Delete removes pages the build no longer writes; the bucket keeps 90 days of versions.
                  Effect: 'Allow',
                  Action: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
                  Resource: sub('arn:${AWS::Partition}:s3:::${SiteBucket}/*')
                },
                {
                  Effect: 'Allow',
                  Action: ['cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation', 'cloudfront:GetDistribution'],
                  Resource: sub('arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${DistributionId}')
                },
                {
                  Effect: 'Allow',
                  Action: [
                    'cloudfront-keyvaluestore:DescribeKeyValueStore',
                    'cloudfront-keyvaluestore:ListKeys',
                    'cloudfront-keyvaluestore:UpdateKeys'
                  ],
                  Resource: ref('RedirectStoreArn')
                },
                {
                  // Read-only: the deploy refuses to publish unless the live template matches the generated one.
                  Effect: 'Allow',
                  Action: ['cloudformation:DescribeStacks', 'cloudformation:GetTemplate'],
                  Resource: sub('arn:${AWS::Partition}:cloudformation:${AWS::Region}:${AWS::AccountId}:stack/${SiteStack}/*')
                }
              ]
            }
          }
        ]
      }
    }
  },
  { DeploymentRoleArn: output(get('DeploymentRole', 'Arn')) },
  {
    Parameters: {
      SiteStack: { Type: 'String' },
      SiteBucket: { Type: 'String' },
      DistributionId: { Type: 'String' },
      RedirectStoreArn: { Type: 'String' }
    }
  }
);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = join(dirname(fileURLToPath(import.meta.url)), 'generated');
  mkdirSync(out, { recursive: true });
  for (const [name, body] of Object.entries({ certificate, site, delivery }))
    writeFileSync(join(out, `${name}.json`), JSON.stringify(body, null, 2) + '\n');
}
