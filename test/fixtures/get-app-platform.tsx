import GetAppClient from '../../app/get-app/get-app-client';

export default function GetAppPlatform({platform,userAgent,touchPoints=0,destination,preferOpen,nativeHandoff}:{
 platform:string;userAgent:string;touchPoints?:number;destination?:string;preferOpen?:boolean;nativeHandoff?:boolean;
}){
 Object.defineProperties(navigator,{
  platform:{value:platform,configurable:true},
  userAgent:{value:userAgent,configurable:true},
  maxTouchPoints:{value:touchPoints,configurable:true},
 });
 return <GetAppClient accountId="fixture-account" dmgUrl="https://download.test/Tukido.dmg" firstName="Alex"
  destination={destination} preferOpen={preferOpen} nativeHandoff={nativeHandoff}/>;
}
