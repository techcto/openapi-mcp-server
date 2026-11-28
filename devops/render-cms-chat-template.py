#!/usr/bin/env python3
"""Wrap the published Chat parameter contract with a CloudFormation-owned CMS credential."""
import json
import sys
from pathlib import Path

summary_path, template_url, output_path = sys.argv[1:]
summary = json.loads(Path(summary_path).read_text())
parameters = {}
nested = {}
for field in summary['Parameters']:
    name = field['ParameterKey']
    if name == 'McpCredentialSecretArn':
        continue
    definition = {'Type': field['ParameterType']}
    for source, target in [('DefaultValue', 'Default'), ('Description', 'Description'), ('NoEcho', 'NoEcho')]:
        if source in field:
            definition[target] = field[source]
    allowed = field.get('ParameterConstraints', {}).get('AllowedValues')
    if allowed:
        definition['AllowedValues'] = allowed
    parameters[name] = definition
    reference = {'Ref': name}
    nested[name] = {'Fn::Join': [',', reference]} if field['ParameterType'] == 'CommaDelimitedList' or field['ParameterType'].startswith('List<') else reference
parameters['CmsContextToken'] = {
    'Type': 'String', 'NoEcho': True, 'MinLength': 16, 'MaxLength': 2000,
    'AllowedPattern': r'^[A-Za-z0-9+/=:-]+$',
    'Description': 'Website-scoped read-only CMS MCP credential. Stored in the stack-owned secret.',
}
nested['McpCredentialSecretArn'] = {'Ref': 'CmsContextCredential'}
template = {
    'AWSTemplateFormatVersion': '2010-09-09',
    'Description': 'AgentCore Chat with a CloudFormation-owned website-scoped CMS MCP credential.',
    'Parameters': parameters,
    'Resources': {
        'CmsContextCredential': {
            'Type': 'AWS::SecretsManager::Secret',
            'Properties': {
                'Description': 'Website-scoped read-only CMS MCP credential',
                'SecretString': {'Fn::Sub': '{"token":"${CmsContextToken}"}'},
                'Tags': [{'Key': 'SolodevStack', 'Value': {'Ref': 'AWS::StackName'}}],
            },
        },
        'Chat': {
            'Type': 'AWS::CloudFormation::Stack',
            'Properties': {'TemplateURL': template_url, 'Parameters': nested},
        },
    },
    'Outputs': {
        name: {'Value': {'Fn::GetAtt': ['Chat', 'Outputs.' + name]}}
        for name in ['RuntimeArn', 'ChatApiUrl', 'RuntimeRoleArn', 'RuntimeNetworkMode']
    },
}
Path(output_path).write_text(json.dumps(template, indent=2) + '\n')
