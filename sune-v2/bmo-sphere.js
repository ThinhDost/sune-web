(function () {
  'use strict';
  // An analytic 3D sphere: surface normals and the original face are rendered in
  // WebGL. The face texture rotates with the body; eye tracking adds a small glance.
  const vertexSource = `attribute vec2 aPoint; varying vec2 vPoint;
    void main(){vPoint=aPoint;gl_Position=vec4(aPoint,0.,1.);}`;
  const fragmentSource = `precision mediump float;
    varying vec2 vPoint; uniform sampler2D uFace; uniform float uReady;
    uniform vec3 uPose; uniform vec2 uGaze;
    void main(){
      vec2 p=vPoint/.985; float r=length(p); if(r>=1.) discard;
      vec3 normal=vec3(p,sqrt(max(0.,1.-dot(p,p))));
      vec3 local=normal;
      float c=cos(uPose.z),s=sin(uPose.z);
      local.xy=vec2(c*local.x+s*local.y,-s*local.x+c*local.y);
      c=cos(uPose.x);s=sin(uPose.x);
      local=vec3(c*local.x-s*local.z,local.y,s*local.x+c*local.z);
      c=cos(uPose.y);s=sin(uPose.y);
      local=vec3(local.x,c*local.y+s*local.z,-s*local.y+c*local.z);
      vec2 uv=vec2(local.x/2.+.5,local.y/1.6+.5);
      // Warp only the uniform mint area around each eye, preserving the smile.
      float eyeL=1.-smoothstep(.8,1.3,length((uv-vec2(.272,.597))/vec2(.060,.095)));
      float eyeR=1.-smoothstep(.8,1.3,length((uv-vec2(.752,.593))/vec2(.060,.095)));
      uv-=uGaze*.009*max(eyeL,eyeR);
      vec3 mint=vec3(.847,.969,.816);
      vec3 paint=texture2D(uFace,clamp(uv,vec2(.02),vec2(.98))).rgb;
      vec3 albedo=mix(mint,paint,uReady*smoothstep(.08,.3,local.z));
      vec3 light=normalize(vec3(-.6,.8,1.2));
      float diffuse=max(0.,dot(normal,light));
      float specular=pow(max(0.,dot(normal,normalize(light+vec3(0.,0.,1.)))),45.);
      vec3 color=albedo*(.40+.62*diffuse);
      color+=vec3(.19,.24,.18)*specular;
      color+=vec3(.06,.14,.11)*pow(1.-normal.z,3.);
      float alpha=1.-smoothstep(.987,1.,r);
      gl_FragColor=vec4(color,alpha);
    }`;

  window.SuneBMOSphere = {
    create(button) {
      const canvas = button.querySelector('canvas');
      const pose = { yaw: 0, pitch: 0, roll: 0, lookX: 0, lookY: 0 };
      let gl, program, buffer, texture, faceImage, uniforms, frame, disposed = false;
      let active = false, motion = false, initialized = false, size = 210, ready = 0;
      const setters = {};
      function fallback() {
        button.dataset.renderer = 'image'; button.classList.remove('bmo-webgl-ready');
        cancelAnimationFrame(frame); frame = null;
      }
      function compile(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); return null; }
        return shader;
      }
      function initialize() {
        initialized = true;
        try {
          gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: 'low-power' });
          if (!gl) return fallback();
          const vertex = compile(gl.VERTEX_SHADER, vertexSource), fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
          if (!vertex || !fragment) { if (vertex) gl.deleteShader(vertex); if (fragment) gl.deleteShader(fragment); return fallback(); }
          program = gl.createProgram(); gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
          gl.deleteShader(vertex); gl.deleteShader(fragment);
          if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return fallback();
          gl.useProgram(program);
          buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
          const point = gl.getAttribLocation(program, 'aPoint'); gl.enableVertexAttribArray(point);
          gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
          uniforms = Object.fromEntries(['uPose','uGaze','uReady','uFace'].map(key => [key, gl.getUniformLocation(program, key)]));
          texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([216,247,208,255]));
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.uniform1i(uniforms.uFace, 0);
          faceImage = new Image();
          faceImage.onload = () => {
            if (disposed || !gl || gl.isContextLost()) return;
            gl.bindTexture(gl.TEXTURE_2D, texture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, faceImage);
            ready = 1; button.classList.add('bmo-webgl-ready'); schedule();
          };
          faceImage.src = 'assets/companions/bmo-smile.jpg';
          button.dataset.renderer = 'webgl';
          resize(size);
        } catch (_) { fallback(); }
      }
      function draw() {
        frame = null;
        if (disposed || !active || !uniforms || gl.isContextLost()) return;
        gl.uniform3f(uniforms.uPose, pose.yaw, pose.pitch, pose.roll);
        gl.uniform2f(uniforms.uGaze, pose.lookX, -pose.lookY);
        gl.uniform1f(uniforms.uReady, ready);
        gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      function schedule() { if (!frame && active && !disposed) frame = requestAnimationFrame(draw); }
      function resize(nextSize) {
        size = nextSize;
        if (!gl || gl.isContextLost()) return;
        const resolution = Math.round(size * Math.min(devicePixelRatio || 1, 1.75));
        if (canvas.width !== resolution) { canvas.width = canvas.height = resolution; gl.viewport(0,0,resolution,resolution); }
        schedule();
      }
      function reset() {
        Object.values(setters).forEach(setter => setter.tween.pause());
        Object.keys(pose).forEach(key => { pose[key] = 0; }); schedule();
      }
      function setMotion(next) {
        motion = next;
        if (motion && window.gsap && !setters.yaw) {
          Object.keys(pose).forEach(key => { setters[key] = gsap.quickTo(pose, key, { duration: .5, ease: 'power3.out', onUpdate: schedule }); });
        }
        if (!motion) reset();
      }
      function lost(event) { event.preventDefault(); fallback(); }
      canvas.addEventListener('webglcontextlost', lost);
      return {
        setActive(next) { active = next; if (active) { if (!initialized) initialize(); schedule(); } else { reset(); cancelAnimationFrame(frame); frame = null; } },
        setMotion, resize, reset,
        lookAt(x, y) {
          if (!active || !motion || !setters.yaw || !uniforms || gl.isContextLost()) return;
          const clamp = value => Math.max(-1, Math.min(1, value));
          const dx = clamp(x), dy = clamp(y);
          setters.yaw(dx * .38); setters.pitch(dy * .25); setters.roll(-dx * .10);
          setters.lookX(dx); setters.lookY(dy);
        },
        dispose() {
          disposed = true; cancelAnimationFrame(frame);
          Object.values(setters).forEach(setter => setter.tween.kill());
          canvas.removeEventListener('webglcontextlost', lost);
          if (faceImage) faceImage.onload = null;
          if (gl) {
            if (texture) gl.deleteTexture(texture); if (buffer) gl.deleteBuffer(buffer); if (program) gl.deleteProgram(program);
            gl.getExtension('WEBGL_lose_context')?.loseContext();
          }
        }
      };
    }
  };
})();
