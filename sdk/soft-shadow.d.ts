import * as T from 'three/webgpu';
type Inputs = {
    depthTexture: T.DepthTexture;
    shadowCoord: T.Node<'vec3'>;
    shadow: T.LightShadow;
};
/** An even shadow edge, `shadow.radius` texels wide. */
export declare const softShadow: T.TSL.FnNode<[T.TSL.ProxiedObject<Inputs>], T.Node<"float">>;
type Num = T.Node<'float'>;
/**
 * The shadows of the lamp over the player and the guitar. A material that names a
 * `lift` in its user data takes its hard shadows only from the guitar itself.
 * What stands higher than that is a hand, which throws a soft one.
 */
export declare function softboxShadow(lamp: T.DirectionalLight, guitar: T.Object3D): {
    filter: T.TSL.FnNode<[T.TSL.ProxiedObject<Inputs>], Num>;
    follow(offset: T.Vector3, { left, right, top, bottom, near, far }: T.OrthographicCamera, performing: boolean): void;
    dispose: () => void;
};
/** Give a part of the guitar the soft shadow of the hand over it. */
export declare function underHand(mat: T.NodeMaterial, lift: number, lamp: T.Node<'float'>): void;
export {};
