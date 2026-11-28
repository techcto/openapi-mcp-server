#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import yaml from 'js-yaml';

// Use the repository's existing YAML dependency and the same CloudFormation tag schema as its contract checks.
const tags = ['Ref', 'Condition', 'Sub', 'GetAtt', 'Join', 'Split', 'Select', 'Equals', 'Not', 'If', 'And', 'Or', 'Contains']
  .flatMap(name => ['scalar', 'sequence'].map(kind => new yaml.Type(`!${name}`, {
    kind, construct: value => ({ [name === 'Ref' || name === 'Condition' ? name : `Fn::${name}`]: value }),
  })));
const [sourcePath, templateUrl, outputPath] = process.argv.slice(2);
const source = yaml.load(readFileSync(sourcePath, 'utf8'), { schema: yaml.DEFAULT_SCHEMA.extend(tags) });
const parameters = structuredClone(source.Parameters);
delete parameters.McpCredentialSecretArn;
const nested = Object.fromEntries(Object.entries(parameters).map(([name, definition]) => {
  const ref = { Ref: name };
  return [name, definition.Type === 'CommaDelimitedList' || definition.Type.startsWith('List<') ? { 'Fn::Join': [',', ref] } : ref];
}));
parameters.CmsContextToken = {
  Type: 'String', NoEcho: true, MinLength: 16, MaxLength: 2000,
  AllowedPattern: '^[A-Za-z0-9+/=:-]+$',
  Description: 'Website-scoped read-only CMS MCP credential. Stored in the stack-owned secret.',
};
nested.McpCredentialSecretArn = { Ref: 'CmsContextCredential' };
const template = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description: 'AgentCore Chat with a CloudFormation-owned website-scoped CMS MCP credential.',
  Parameters: parameters,
  Resources: {
    CmsContextCredential: {
      Type: 'AWS::SecretsManager::Secret',
      Properties: {
        Description: 'Website-scoped read-only CMS MCP credential',
        SecretString: { 'Fn::Sub': '{"token":"${CmsContextToken}"}' },
        Tags: [{ Key: 'SolodevStack', Value: { Ref: 'AWS::StackName' } }],
      },
    },
    Chat: { Type: 'AWS::CloudFormation::Stack', Properties: { TemplateURL: templateUrl, Parameters: nested } },
  },
  Outputs: Object.fromEntries(['RuntimeArn', 'ChatApiUrl', 'RuntimeRoleArn', 'RuntimeNetworkMode']
    .map(name => [name, { Value: { 'Fn::GetAtt': ['Chat', `Outputs.${name}`] } }])),
};
writeFileSync(outputPath, JSON.stringify(template, null, 2) + '\n');
