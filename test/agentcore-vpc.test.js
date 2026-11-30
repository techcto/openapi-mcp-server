import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import yaml from 'js-yaml';
const names=['Ref','Sub','GetAtt','Equals','Not','If','And','Or','Condition','Contains','Join','Split'];
const tags=names.flatMap(name=>['scalar','sequence'].map(kind=>new yaml.Type('!'+name,{kind,construct:value=>({[name]:value})})));
const read=name=>yaml.load(readFileSync(new URL('../devops/cloudformation/'+name,import.meta.url),'utf8'),{schema:yaml.DEFAULT_SCHEMA.extend(tags)});
for(const name of ['agentcore-runtime.yaml','agentcore-chat.yaml']) test(`${name} owns its VPC access rule without owning CMS resources`,()=>{
 const t=read(name);
 assert.deepEqual(t.Parameters.NetworkMode.AllowedValues,['PUBLIC','VPC']);
 assert.equal(t.Resources.AgentCoreSecurityGroup.Type,'AWS::EC2::SecurityGroup');
 assert.equal(t.Resources.CmsRuntimeIngress.Condition,'ConnectCmsGroup');
 assert.deepEqual(t.Resources.CmsRuntimeIngress.Properties.GroupId,{Ref:'CmsSecurityGroupId'});
 assert.deepEqual(t.Resources.CmsRuntimeIngress.Properties.SourceSecurityGroupId,{Ref:'AgentCoreSecurityGroup'});
 assert(!Object.values(t.Resources).some(r=>r.Type==='AWS::EC2::VPC'));
 assert.equal(t.Parameters.CmsPort.Default,443);
});
