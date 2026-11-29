import GetAppClient from '../../app/get-app/get-app-client';

export default function GetAppPlatform({platform,userAgent,touchPoints=0}:{
 platform:string;userAgent:string;touchPoints?:number;
}){
 Object.defineProperties(navigator,{
  platform:{value:platform,configurable:true},
  userAgent:{value:userAgent,configurable:true},
  maxTouchPoints:{value:touchPoints,configurable:true},
 });
 return <GetAppClient accountId="fixture-account" dmgUrl="https://download.test/Tukido.dmg" firstName="Alex"/>;
}
